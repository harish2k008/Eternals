import type { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import * as documentService from '../services/document.service.js';
import * as pipelineService from '../services/pipeline.service.js';
import * as extractionService from '../services/extraction.service.js';
import { listActivities } from '../repositories/activity.repository.js';
import { prisma } from '../config/prisma.js';

export const uploadDocuments = asyncHandler(async (req: Request, res: Response) => {
  const files = (req.files as Express.Multer.File[]) ?? [];
  const uploaded: Array<{ document: unknown; jobId: string | null; alreadyRunning: boolean; duplicateOf?: string }> = [];
  const rejected: Array<{ name: string; reason: string }> = [];
  let firstError: unknown = null;

  for (const file of files) {
    try {
      const outcome = await documentService.uploadDocument(req.user!, file, req.ip);
      uploaded.push(outcome);
    } catch (error) {
      if (!firstError) firstError = error;
      rejected.push({
        name: file.originalname,
        reason: error instanceof Error ? error.message : 'Upload failed.',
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
  const items = await listActivities(req.user!.id, limit);
  res.json(items);
});
