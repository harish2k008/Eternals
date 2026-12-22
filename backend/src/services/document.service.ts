import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { Prisma, type Document } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { env } from '../config/env.js';
import { AppError, badRequest, notFound, payloadTooLarge } from '../utils/errors.js';
import { recordActivity } from '../utils/activity.js';
import { serializeDocument, mapDocumentStatus, type SerializedDocument } from '../utils/serialize.js';
import { enqueueExtraction, pipelineWorker } from './pipeline.service.js';
import { logger } from '../utils/logger.js';
import { cleanDbString } from '../utils/textSanitize.js';
import type { DocumentTypeName } from '../config/extractionSchemas.js';
import type { AuthUser } from '../types/index.js';

const ALLOWED: Record<string, { mime: string; extension: string }> = {
  pdf: { mime: 'application/pdf', extension: 'pdf' },
  png: { mime: 'image/png', extension: 'png' },
  jpg: { mime: 'image/jpeg', extension: 'jpg' },
  jpeg: { mime: 'image/jpeg', extension: 'jpg' },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extension: 'docx',
  },
};

const DETECTED_ALLOWED = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export function allowedExtensions() {
  return Object.keys(ALLOWED);
}

/** Validate extension, size and real file signature (magic bytes). Never trust the client MIME type. */
export async function validateUploadedFile(file: { originalname: string; size: number; buffer: Buffer }) {
  const originalName = cleanDbString(path.basename(file.originalname || 'document'));
  const extension = (originalName.split('.').pop() ?? '').toLowerCase();
  const allowed = ALLOWED[extension];
  if (!allowed) {
    throw badRequest(`Unsupported file format ".${extension || '?'}". Use PDF, DOCX, PNG or JPG.`);
  }
  if (file.size <= 0 || file.buffer.length === 0) {
    throw badRequest('The file is empty.');
  }
  if (file.size > env.MAX_UPLOAD_SIZE_MB * 1024 * 1024) {
    throw payloadTooLarge(`File exceeds the ${env.MAX_UPLOAD_SIZE_MB} MB limit.`);
  }
  const detected = await fileTypeFromBuffer(file.buffer);
  if (!detected || !DETECTED_ALLOWED.has(detected.mime)) {
    throw badRequest('File content is not a valid PDF, DOCX, PNG or JPEG file.');
  }
  if (detected.mime !== allowed.mime) {
    throw badRequest(
      `File content (${detected.mime}) does not match the .${extension} extension. Upload the correct file type.`,
    );
  }
  return {
    originalName,
    extension: allowed.extension,
    mimeType: allowed.mime,
    sizeBytes: file.buffer.length,
    checksum: crypto.createHash('sha256').update(file.buffer).digest('hex'),
  };
}

function guessTypeFromName(name: string): string {
  const lower = name.toLowerCase();
  if (/(^|[^a-z])(inv|invoice)/.test(lower)) return 'Invoice';
  if (/(cert|certificate)/.test(lower)) return 'Certificate';
  if (/(frm|form|application)/.test(lower)) return 'Form';
  if (/(rpt|report|statement)/.test(lower)) return 'Report';
  return 'Other';
}

export interface UploadOutcome {
  document: SerializedDocument;
  jobId: string | null;
  alreadyRunning: boolean;
  duplicateOf?: string;
}

const DUPLICATE_IMAGE_MESSAGE = 'Duplicate image detected. This image has already been uploaded.';

function isImageMimeType(mimeType: string): boolean {
  return mimeType.startsWith('image/');
}

function buildDuplicateImageError(existing: { id: string; name: string }, checksum: string): AppError {
  return new AppError(409, DUPLICATE_IMAGE_MESSAGE, 'DUPLICATE_IMAGE', {
    duplicate: true,
    existingDocumentId: existing.id,
    existingDocumentName: existing.name,
    checksum,
  });
}

export async function uploadDocument(user: AuthUser, file: Express.Multer.File, ip?: string): Promise<UploadOutcome> {
  const info = await validateUploadedFile(file);
  const isImage = isImageMimeType(info.mimeType);
  const imageSha256 = isImage ? info.checksum : null;

  // Check for existing identical image before writing to disk, creating records, or running OCR/AI.
  if (imageSha256) {
    const existingImage = await prisma.document.findUnique({
      where: { userId_imageSha256: { userId: user.id, imageSha256 } },
      select: { id: true, name: true },
    });
    if (existingImage) {
      throw buildDuplicateImageError(existingImage, info.checksum);
    }
  }

  const documentId = crypto.randomUUID();
  const relativePath = `${user.id}/${documentId}.${info.extension}`;
  const absolutePath = path.resolve(env.uploadDir, relativePath);
  if (!absolutePath.startsWith(path.resolve(env.uploadDir) + path.sep)) {
    throw badRequest('Invalid storage path.');
  }
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, file.buffer, { flag: 'wx' });

  try {
    const duplicate = !isImage
      ? await prisma.document.findFirst({
          where: { userId: user.id, checksum: info.checksum },
          select: { id: true, name: true },
        })
      : null;

    const document = await prisma.$transaction(async (tx) => {
      const created = await tx.document.create({
        data: {
          id: documentId,
          userId: user.id,
          name: info.originalName,
          mimeType: info.mimeType,
          extension: info.extension,
          sizeBytes: info.sizeBytes,
          checksum: info.checksum,
          imageSha256,
          storagePath: relativePath,
          documentType: guessTypeFromName(info.originalName),
          status: 'uploaded',
          verification: 'pending',
          documentNumber: info.originalName.replace(/\.[^/.]+$/, ''),
          source: 'Web upload',
          uploadedBy: user.fullName,
        },
      });
      await tx.documentVersion.create({
        data: {
          documentId: created.id,
          version: 1,
          storagePath: relativePath,
          sizeBytes: info.sizeBytes,
          checksum: info.checksum,
        },
      });
      await recordActivity(tx, {
        userId: user.id,
        documentId: created.id,
        kind: 'upload',
        action: 'document.uploaded',
        title: 'Document uploaded',
        detail: `Received through web upload · ${(info.sizeBytes / (1024 * 1024)).toFixed(2)} MB · ${info.extension.toUpperCase()}.`,
        metadata: { documentName: info.originalName, checksum: info.checksum },
        ip,
      });
      return created;
    });

    // Queue processing automatically. A duplicate non-image is still processed so the reviewer can compare it.
    const queued = await enqueueExtraction({ documentId: document.id, userId: user.id, trigger: 'upload', ip });
    const refreshed = await prisma.document.findUniqueOrThrow({ where: { id: document.id } });

    return {
      document: serializeDocument(refreshed, user.fullName),
      jobId: queued.job.id,
      alreadyRunning: queued.alreadyRunning,
      duplicateOf: duplicate?.name,
    };
  } catch (error) {
    await fs.unlink(absolutePath).catch(() => undefined);
    // Handle concurrent duplicate image uploads blocked by PostgreSQL UNIQUE (userId, imageSha256).
    if (
      imageSha256 &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      const winner = await prisma.document.findUnique({
        where: { userId_imageSha256: { userId: user.id, imageSha256 } },
        select: { id: true, name: true },
      });
      throw buildDuplicateImageError(
        winner ?? { id: '', name: info.originalName },
        info.checksum,
      );
    }
    throw error;
  }
}

const STATUS_GROUPS: Record<string, string[]> = {
  verified: ['completed'],
  pending_review: ['requires_review'],
  failed: ['failed'],
  processing: ['uploaded', 'queued', 'processing', 'extracting', 'validating'],
};

const STATUS_SORT: Record<string, string> = {
  verified: 'completed',
  pending_review: 'requires_review',
  failed: 'failed',
  processing: 'processing',
};

export interface ListDocumentsQuery {
  search?: string;
  type?: string;
  status?: string;
  verification?: string;
  page: number;
  pageSize: number;
  sortBy: 'name' | 'type' | 'uploadedAt' | 'sizeBytes' | 'status' | 'verification';
  sortDir: 'asc' | 'desc';
}

export async function listDocuments(user: AuthUser, query: ListDocumentsQuery) {
  const where: Prisma.DocumentWhereInput = { userId: user.id };
  if (query.type) where.documentType = query.type;
  if (query.status) where.status = { in: STATUS_GROUPS[query.status] ?? [query.status] };
  if (query.verification) where.verification = query.verification;
  if (query.search) {
    const term = query.search;
    where.OR = [
      { name: { contains: term, mode: 'insensitive' } },
      { vendor: { contains: term, mode: 'insensitive' } },
      { documentNumber: { contains: term, mode: 'insensitive' } },
      { uploadedBy: { contains: term, mode: 'insensitive' } },
      { id: { contains: term, mode: 'insensitive' } },
    ];
  }

  const sortKey = query.sortBy === 'uploadedAt' ? 'createdAt' : query.sortBy;
  const direction = query.sortDir;

  const [total, documents] = await Promise.all([
    prisma.document.count({ where }),
    prisma.document.findMany({
      where,
      orderBy: [{ [sortKey]: direction }, { createdAt: 'desc' }, { id: 'asc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: documents.map((doc) => serializeDocument(doc, user.fullName)),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function listAllDocuments(user: AuthUser): Promise<SerializedDocument[]> {
  const documents = await prisma.document.findMany({
    where: { userId: user.id },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  });
  return documents.map((doc) => serializeDocument(doc, user.fullName));
}

export async function findOwnedDocument(userId: string, documentId: string): Promise<Document> {
  const document = await prisma.document.findFirst({ where: { id: documentId, userId } });
  if (!document) throw notFound('Document not found');
  return document;
}

export async function getDocument(user: AuthUser, documentId: string): Promise<SerializedDocument> {
  const document = await findOwnedDocument(user.id, documentId);
  return serializeDocument(document, user.fullName);
}

export async function getDocumentFile(userId: string, documentId: string) {
  const document = await findOwnedDocument(userId, documentId);
  const absolutePath = path.resolve(env.uploadDir, document.storagePath);
  const root = path.resolve(env.uploadDir) + path.sep;
  if (!absolutePath.startsWith(root)) throw badRequest('Invalid storage path.');
  try {
    await fs.access(absolutePath);
  } catch {
    throw notFound('Stored file is missing on disk.');
  }
  return { document, absolutePath };
}

export async function updateDocumentCategory(
  user: AuthUser,
  documentId: string,
  input: { documentType: DocumentTypeName; reason?: string; reprocess?: boolean },
  ip?: string,
) {
  const document = await findOwnedDocument(user.id, documentId);
  const previousType = document.documentType;
  const note =
    input.reason?.trim() ||
    `Category manually corrected from ${previousType} to ${input.documentType} by ${user.fullName}.`;

  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.document.update({
      where: { id: document.id },
      data: {
        documentType: input.documentType,
        classificationConfidence: 100,
        classificationReason: note,
        classificationSource: 'manual',
        classificationNeedsReview: false,
        classificationMeta: {
          ...((document.classificationMeta as Record<string, unknown> | null) ?? {}),
          manualOverride: {
            previousType,
            newType: input.documentType,
            correctedBy: user.fullName,
            correctedAt: new Date().toISOString(),
            reason: note,
          },
        } as Prisma.InputJsonValue,
      },
    });
    if (!input.reprocess) {
      const latestExtraction = await tx.extractionResult.findFirst({
        where: { documentId: document.id },
        orderBy: { version: 'desc' },
        select: { id: true },
      });
      if (latestExtraction) {
        await tx.extractionResult.update({
          where: { id: latestExtraction.id },
          data: { documentType: input.documentType },
        });
      }
    }
    await recordActivity(tx, {
      userId: user.id,
      documentId: document.id,
      kind: 'classification',
      action: 'document.category_updated',
      title: 'Document category updated',
      detail: note,
      metadata: { documentName: document.name, previousType, newType: input.documentType },
      ip,
    });
    return next;
  });

  let jobId: string | null = null;
  if (input.reprocess) {
    const queued = await enqueueExtraction({ documentId: document.id, userId: user.id, trigger: 'manual', ip });
    jobId = queued.job.id;
  }

  return {
    document: serializeDocument(updated, user.fullName),
    previousType,
    jobId,
  };
}

export async function deleteDocument(user: AuthUser, documentId: string) {
  const document = await findOwnedDocument(user.id, documentId);
  // Prevent any in-flight worker from writing to or recreating records for this document.
  pipelineWorker.cancelDocument(document.id);

  const versions = await prisma.documentVersion.findMany({
    where: { documentId: document.id },
    select: { storagePath: true },
  });
  const root = path.resolve(env.uploadDir) + path.sep;
  const pathsToRemove = Array.from(
    new Set([document.storagePath, ...versions.map((v) => v.storagePath)]),
  )
    .map((rel) => path.resolve(env.uploadDir, rel))
    .filter((abs) => abs.startsWith(root));

  try {
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      // Dismiss any active notifications tied to this document before deleting it
      // so orphaned notifications do not remain visible after refresh.
      await tx.activity.updateMany({
        where: { userId: user.id, documentId: document.id, dismissedAt: null },
        data: { readAt: now, dismissedAt: now },
      });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          documentId: null,
          action: 'document.deleted',
          title: 'Document deleted',
          detail: `Document "${document.name}" was deleted.`,
        },
      });
      await tx.document.delete({ where: { id: document.id } });
    });
  } catch (error) {
    pipelineWorker.clearCancelled(document.id);
    throw error;
  }

  const fileErrors: string[] = [];
  for (const absPath of pathsToRemove) {
    try {
      await fs.unlink(absPath);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'ENOENT') {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn('Failed to remove stored file during document deletion', {
          documentId: document.id,
          path: absPath,
          message: msg,
        });
        fileErrors.push(msg);
      }
    }
  }

  return {
    id: document.id,
    name: document.name,
    deleted: true,
    filesRemoved: pathsToRemove.length - fileErrors.length,
    ...(fileErrors.length > 0 ? { fileWarnings: fileErrors } : {}),
  };
}

export async function getDocumentStatusSummary(userId: string) {
  const docs = await prisma.document.groupBy({
    by: ['status'],
    where: { userId },
    _count: { _all: true },
  });
  return docs.map((row) => ({
    rawStatus: row.status,
    status: mapDocumentStatus(row.status),
    count: row._count._all,
  }));
}
