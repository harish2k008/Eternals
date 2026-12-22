import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import type { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import * as documentService from '../services/document.service.js';
import * as exportService from '../services/export.service.js';
import * as pipelineService from '../services/pipeline.service.js';
import * as extractionService from '../services/extraction.service.js';
import * as reviewService from '../services/review.service.js';
import {
  dismissActivity,
  dismissAllActivities,
  listActivities,
  markActivityRead,
} from '../repositories/activity.repository.js';
import { prisma } from '../config/prisma.js';

export const uploadDocuments = asyncHandler(async (req: Request, res: Response) => {
  const files = (req.files as Express.Multer.File[]) ?? [];
  const uploaded: Array<{ document: unknown; jobId: string | null; alreadyRunning: boolean; duplicateOf?: string }> = [];
  const rejected: Array<{
    name: string;
    reason: string;
    code?: string;
    duplicate?: boolean;
    existingDocumentId?: string;
    existingDocumentName?: string;
  }> = [];
  let firstError: unknown = null;

  for (const file of files) {
    try {
      const outcome = await documentService.uploadDocument(req.user!, file, req.ip);
      uploaded.push(outcome);
    } catch (error) {
      if (!firstError) firstError = error;
      const details =
        error instanceof AppError && error.details && typeof error.details === 'object'
          ? (error.details as { existingDocumentId?: string; existingDocumentName?: string; duplicate?: boolean })
          : undefined;
      rejected.push({
        name: file.originalname,
        reason: error instanceof Error ? error.message : 'Upload failed.',
        ...(error instanceof AppError ? { code: error.code } : {}),
        ...(details?.duplicate
          ? {
              duplicate: true,
              existingDocumentId: details.existingDocumentId,
              existingDocumentName: details.existingDocumentName,
            }
          : {}),
      });
    }
  }

  if (uploaded.length === 0) {
    if (firstError instanceof AppError) throw firstError;
    throw new AppError(400, rejected[0]?.reason ?? 'No files could be uploaded.', 'UPLOAD_FAILED');
  }
  res.status(201).json({ uploaded, rejected });
});

export const listDocuments = asyncHandler(async (req: Request, res: Response) => {
  const result = await documentService.listDocuments(req.user!, req.query as never);
  res.json(result);
});

export const listAllDocuments = asyncHandler(async (req: Request, res: Response) => {
  const items = await documentService.listAllDocuments(req.user!);
  res.json(items);
});

export const getDocument = asyncHandler(async (req: Request, res: Response) => {
  const document = await documentService.getDocument(req.user!, req.params.id);
  res.json(document);
});

export const deleteDocument = asyncHandler(async (req: Request, res: Response) => {
  const result = await documentService.deleteDocument(req.user!, req.params.id);
  res.json(result);
});

export const patchDocumentCategory = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as { documentType: string; reason?: string; reprocess?: boolean };
  const result = await documentService.updateDocumentCategory(
    req.user!,
    req.params.id,
    body as { documentType: never; reason?: string; reprocess?: boolean },
    req.ip,
  );
  res.json(result);
});

function encodeRfc5987Filename(name: string): string {
  return encodeURIComponent(name).replace(/['()]/g, escape).replace(/\*/g, '%2A');
}

function asciiFallbackFilename(name: string): string {
  const cleaned = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  return cleaned || 'document';
}

/**
 * High-performance inline preview endpoint:
 * - No blocking AuditLog DB write on every preview open.
 * - ETag / If-None-Match (304 Not Modified) for instant repeated previews.
 * - HTTP Range support (206 Partial Content) for progressive multi-page PDF streaming.
 * - Strict Content-Disposition: inline + X-Content-Type-Options: nosniff.
 */
export const previewDocument = asyncHandler(async (req: Request, res: Response) => {
  const { document, absolutePath } = await documentService.getDocumentFile(req.user!.id, req.params.id);
  const stat = await fsPromises.stat(absolutePath);
  const etag = `"${document.checksum.slice(0, 16)}-${stat.size}-${Math.floor(stat.mtimeMs)}"`;

  res.setHeader('Content-Type', document.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader(
    'Content-Disposition',
    `inline; filename="${asciiFallbackFilename(document.name)}"; filename*=UTF-8''${encodeRfc5987Filename(document.name)}`,
  );

  if (req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return;
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader.trim())) {
    const [rawStart, rawEnd] = rangeHeader.trim().replace(/^bytes=/, '').split('-');
    const total = stat.size;
    let start = rawStart === '' ? 0 : Number(rawStart);
    let end = rawEnd === '' ? total - 1 : Number(rawEnd);

    if (rawStart === '' && rawEnd !== '') {
      const suffixLen = Number(rawEnd);
      start = Math.max(0, total - suffixLen);
      end = total - 1;
    }

    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= total || start > end) {
      res.setHeader('Content-Range', `bytes */${total}`);
      res.status(416).end();
      return;
    }
    end = Math.min(end, total - 1);
    const chunkSize = end - start + 1;

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(chunkSize));

    const stream = fs.createReadStream(absolutePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.destroy();
    });
    res.on('close', () => stream.destroy());
    stream.pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(stat.size));
  const stream = fs.createReadStream(absolutePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.destroy();
  });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
});

export const downloadDocument = asyncHandler(async (req: Request, res: Response) => {
  const { document, absolutePath } = await documentService.getDocumentFile(req.user!.id, req.params.id);
  await prisma.auditLog.create({
    data: {
      userId: req.user!.id,
      documentId: document.id,
      action: 'document.downloaded',
      title: 'Document downloaded',
      detail: `Original file "${document.name}" was downloaded.`,
    },
  });
  res.setHeader('Content-Type', document.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(absolutePath, document.name);
});

export const extractDocument = asyncHandler(async (req: Request, res: Response) => {
  const result = await pipelineService.enqueueExtraction({
    documentId: req.params.id,
    userId: req.user!.id,
    trigger: 'manual',
    ip: req.ip,
  });
  res.status(202).json({
    job: pipelineService.serializeJob(result.job),
    alreadyRunning: result.alreadyRunning,
  });
});

export const getExtraction = asyncHandler(async (req: Request, res: Response) => {
  const result = await extractionService.getExtraction(req.user!.id, req.params.id);
  res.json(result);
});

export const getExtractionHistory = asyncHandler(async (req: Request, res: Response) => {
  const result = await extractionService.getExtractionHistory(req.user!.id, req.params.id);
  res.json(result);
});

export const patchExtractionField = asyncHandler(async (req: Request, res: Response) => {
  const { fieldId, value } = req.body as { fieldId: string; value: string | null };
  const result = await extractionService.patchExtractionField(req.user!, req.params.id, fieldId, value);
  res.json(result);
});

export const runValidation = asyncHandler(async (req: Request, res: Response) => {
  const result = await extractionService.runValidation(req.user!, req.params.id);
  res.json(result);
});

export const getValidation = asyncHandler(async (req: Request, res: Response) => {
  const result = await extractionService.getValidation(req.user!.id, req.params.id);
  res.json(result);
});

export const listActivitiesHandler = asyncHandler(async (req: Request, res: Response) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 30) || 30));
  const activeOnly = req.query.activeOnly === 'true' || req.query.activeOnly === '1';
  const items = await listActivities(req.user!.id, limit, { activeOnly });
  res.json(items);
});

export const markActivityReadHandler = asyncHandler(async (req: Request, res: Response) => {
  const item = await markActivityRead(req.user!.id, req.params.id);
  res.json(item);
});

export const dismissActivityHandler = asyncHandler(async (req: Request, res: Response) => {
  const item = await dismissActivity(req.user!.id, req.params.id);
  res.json(item);
});

export const dismissAllActivitiesHandler = asyncHandler(async (req: Request, res: Response) => {
  const result = await dismissAllActivities(req.user!.id);
  res.json(result);
});

export const exportDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
  const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
  const result = await exportService.exportDocumentsData(req.user!, [req.params.id], format);
  res.setHeader('Content-Type', result.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(result.buffer);
});

export const exportDocumentsBulkHandler = asyncHandler(async (req: Request, res: Response) => {
  const { ids, format } = req.body as { ids: string[]; format: 'csv' | 'xlsx' };
  const result = await exportService.exportDocumentsData(req.user!, ids, format);
  res.setHeader('Content-Type', result.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(result.buffer);
});

export const approveImageQualityHandler = asyncHandler(async (req: Request, res: Response) => {
  const { comments } = req.body as { comments?: string };
  const result = await reviewService.approveImageQuality(req.user!, req.params.id, comments ?? '');
  res.json(result);
});
