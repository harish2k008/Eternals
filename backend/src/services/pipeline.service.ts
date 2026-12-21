import fs from 'node:fs/promises';
import path from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import { Prisma, type Document, type ProcessingJob, type User } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { env } from '../config/env.js';
import { PIPELINE_STAGES } from '../config/pipelineStages.js';
import { defaultSettings, mergeSettings, type AppSettingsShape } from '../config/defaultSettings.js';
import { recordActivity } from '../utils/activity.js';
import { AppError, conflict, notFound } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { cleanDbJson, cleanDbString, cleanDbText } from '../utils/textSanitize.js';
import {
  classifyDocument,
  extractDocument,
  getGeminiFallbackModel,
  getGeminiModel,
  isGeminiConfigured,
  type RetryEvent,
} from './gemini.service.js';
import { resolveClassification } from './classification.service.js';
import { extractDocumentText, type TextExtractionResult } from './textExtraction.service.js';
import { validateFields, type FieldDraft, type RawFieldInput, type ValidationOutcome } from './validation.service.js';
import type { StageMessage, StageState, AiExtractionResponse } from '../types/index.js';

interface RecordedRetryEvent {
  model: string;
  attempt: number;
  delayMs: number;
  code: string;
  httpStatus?: number;
  switchedToFallback?: boolean;
}

function recordRetryEvent(target: RecordedRetryEvent[], event: RetryEvent) {
  target.push({
    model: event.model,
    attempt: event.attempt,
    delayMs: event.delayMs,
    code: event.code,
    httpStatus: event.httpStatus,
    ...(event.switchedToFallback ? { switchedToFallback: true } : {}),
  });
}

function retryEventToMessage(event: RecordedRetryEvent): StageMessage {
  if (event.switchedToFallback) {
    return {
      level: 'warning',
      text: `Primary model exhausted retries (${event.code}${event.httpStatus ? ` · HTTP ${event.httpStatus}` : ''}). Switched to fallback model "${event.model}".`,
    };
  }
  return {
    level: 'warning',
    text: `Gemini model "${event.model}" attempt ${event.attempt} failed (${event.code}${event.httpStatus ? ` · HTTP ${event.httpStatus}` : ''}). Retried after ${event.delayMs} ms.`,
  };
}

function initialStages(): StageState[] {
  return PIPELINE_STAGES.map((stage) => ({
    ...stage,
    status: 'pending' as const,
    progress: 0,
    durationMs: 0,
    startedAt: null,
    finishedAt: null,
    error: null,
    output: null,
    messages: [{ level: 'info' as const, text: 'Waiting for the previous stage to complete.' }],
  }));
}

function overallProgress(stages: StageState[], finished = false): number {
  if (stages.length === 0) return 0;
  const raw = Math.round(stages.reduce((sum, stage) => sum + stage.progress, 0) / stages.length);
  return finished ? raw : Math.min(99, raw);
}

export function serializeJob(job: ProcessingJob) {
  return {
    id: job.id,
    documentId: job.documentId,
    status: job.status,
    stage: job.stage,
    progress: job.progress,
    stages: (job.stages as unknown as StageState[]) ?? [],
    error: job.error ?? null,
    attempts: job.attempts,
    durationMs: job.durationMs ?? null,
    startedAt: job.startedAt?.toISOString() ?? null,
    finishedAt: job.finishedAt?.toISOString() ?? null,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

function inferTypeFromName(name: string): string {
  const lower = name.toLowerCase();
  if (/(^|[^a-z])(inv|invoice)/.test(lower)) return 'Invoice';
  if (/(cert|certificate)/.test(lower)) return 'Certificate';
  if (/(frm|form|application)/.test(lower)) return 'Form';
  if (/(rpt|report|statement)/.test(lower)) return 'Report';
  return 'Other';
}

function stripToNumber(value: string | null | undefined): number | null {
  if (!value) return null;
  const cleaned = value.replace(/[^0-9.-]+/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 2),
  );
}

function similarity(a: string, b: string): number {
  const setA = tokens(a);
  const setB = tokens(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let shared = 0;
  for (const word of setA) if (setB.has(word)) shared += 1;
  return shared / (setA.size + setB.size - shared);
}

function duplicateThreshold(sensitivity: AppSettingsShape['processing']['duplicateSensitivity']): number {
  if (sensitivity === 'low') return 0.95;
  if (sensitivity === 'high') return 0.75;
  return 0.85;
}

async function loadSettings(userId: string, user: User): Promise<AppSettingsShape> {
  const stored = await prisma.applicationSettings.findUnique({ where: { userId } });
  const base = defaultSettings(user);
  if (stored && stored.data && typeof stored.data === 'object') {
    return mergeSettings(base, stored.data as Partial<AppSettingsShape>);
  }
  return base;
}

interface JobContext {
  job: ProcessingJob;
  document: Document;
  user: User;
  settings: AppSettingsShape;
  stages: StageState[];
  text: string;
  cachedExtraction: TextExtractionResult | null;
  pageCount: number;
  wasOcr: boolean;
  documentType: string;
  classificationConfidence: number | null;
  classificationReason: string | null;
  classificationSource: string | null;
  classificationNeedsReview: boolean;
  classificationMeta: Record<string, unknown> | null;
  vendor: string | null;
  documentNumber: string | null;
  summary: string;
  aiResult: AiExtractionResponse | null;
  outcome: ValidationOutcome | null;
}

class DocumentDeletedError extends Error {
  constructor(documentId: string) {
    super(`Document ${documentId} was deleted while processing.`);
    this.name = 'DocumentDeletedError';
  }
}

class PipelineWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = new Set<string>();
  private cancelledDocuments = new Set<string>();
  private concurrency = 3;
  private tickInProgress = false;

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), 1000);
    // Requeue jobs that were interrupted by a crash or restart.
    void this.recover().finally(() => void this.tick());
  }

  async stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    // Give running jobs a short window to finish persisting.
    const deadline = Date.now() + 5000;
    while (this.running.size > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  kick() {
    setImmediate(() => void this.tick());
  }

  cancelDocument(documentId: string) {
    this.cancelledDocuments.add(documentId);
  }

  clearCancelled(documentId: string) {
    this.cancelledDocuments.delete(documentId);
  }

  private async ensureDocumentExists(documentId: string) {
    if (this.cancelledDocuments.has(documentId)) {
      throw new DocumentDeletedError(documentId);
    }
    const exists = await prisma.document.findUnique({ where: { id: documentId }, select: { id: true } });
    if (!exists) {
      throw new DocumentDeletedError(documentId);
    }
  }

  private async recover() {
    try {
      await prisma.processingJob.updateMany({
        where: { status: 'processing' },
        data: { status: 'queued', stage: 'ingestion', progress: 0 },
      });
    } catch (error) {
      logger.error('Pipeline recovery failed', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async tick() {
    if (this.tickInProgress) return;
    this.tickInProgress = true;
    try {
      const slots = this.concurrency - this.running.size;
      if (slots <= 0) return;
      const jobs = await prisma.processingJob.findMany({
        where: { status: 'queued' },
        orderBy: { createdAt: 'asc' },
        take: slots * 2,
      });
      for (const job of jobs) {
        if (this.running.size >= this.concurrency) break;
        if (this.running.has(job.id)) continue;
        if (this.cancelledDocuments.has(job.documentId)) continue;
        const claimed = await prisma.processingJob.updateMany({
          where: { id: job.id, status: 'queued' },
          data: { status: 'processing', startedAt: new Date(), attempts: { increment: 1 } },
        });
        if (claimed.count === 0) continue;
        this.running.add(job.id);
        void this.runJob(job.id).finally(() => this.running.delete(job.id));
      }
    } catch (error) {
      logger.error('Pipeline tick failed', {
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      this.tickInProgress = false;
    }
  }

  private async persistStages(ctx: JobContext, stageId: string, finished = false) {
    await this.ensureDocumentExists(ctx.document.id);
    const progress = overallProgress(ctx.stages, finished);
    await prisma.processingJob.update({
      where: { id: ctx.job.id },
      data: {
        stage: stageId,
        progress,
        stages: cleanDbJson(ctx.stages) as unknown as Prisma.InputJsonValue,
      },
    });
  }

  private async runStage<T>(
    ctx: JobContext,
    stageId: string,
    fn: () => Promise<{
      messages: StageMessage[];
      status?: StageState['status'];
      result?: T;
      output?: Record<string, unknown>;
    }>,
  ): Promise<{ status: StageState['status']; result?: T }> {
    await this.ensureDocumentExists(ctx.document.id);
    const index = ctx.stages.findIndex((stage) => stage.id === stageId);
    if (index === -1) throw new Error(`Unknown pipeline stage: ${stageId}`);
    const started = Date.now();
    const startedAtIso = new Date(started).toISOString();
    ctx.stages[index] = {
      ...ctx.stages[index],
      status: 'active',
      progress: 25,
      durationMs: 0,
      startedAt: startedAtIso,
      finishedAt: null,
      error: null,
      output: null,
      messages: [{ level: 'info', text: 'Stage in progress.' }],
    };
    await this.persistStages(ctx, stageId, false);

    try {
      const outcome = await fn();
      await this.ensureDocumentExists(ctx.document.id);
      const finished = Date.now();
      const durationMs = Math.max(1, finished - started);
      const finalStatus = outcome.status ?? 'completed';
      ctx.stages[index] = {
        ...ctx.stages[index],
        status: finalStatus,
        progress: 100,
        durationMs,
        startedAt: startedAtIso,
        finishedAt: new Date(finished).toISOString(),
        error: null,
        output: outcome.output ?? null,
        messages: outcome.messages,
      };
      await this.persistStages(ctx, stageId, false);
      return { status: finalStatus, result: outcome.result };
    } catch (error) {
      if (error instanceof DocumentDeletedError) throw error;
      const finished = Date.now();
      const durationMs = Math.max(1, finished - started);
      const message = cleanDbString(error instanceof Error ? error.message : 'Unexpected error');
      ctx.stages[index] = {
        ...ctx.stages[index],
        status: 'failed',
        progress: 100,
        durationMs,
        startedAt: startedAtIso,
        finishedAt: new Date(finished).toISOString(),
        error: message,
        output:
          error instanceof AppError
            ? cleanDbJson({
                code: error.code,
                status: error.status,
                ...(error.details && typeof error.details === 'object' ? (error.details as Record<string, unknown>) : {}),
              })
            : { errorType: error instanceof Error ? error.name : 'Error' },
        messages: [{ level: 'error', text: message }],
      };
      await this.persistStages(ctx, stageId, false).catch(() => undefined);
      throw error;
    }
  }

  private buildAttachment(buffer: Buffer, mimeType: string, text: string) {
    const isImage = mimeType.startsWith('image/');
    const isScannedPdf = mimeType === 'application/pdf' && text.trim().length < 40;
    if (isImage || isScannedPdf) {
      return { mimeType, dataBase64: buffer.toString('base64') };
    }
    return undefined;
  }

  private async runJob(jobId: string) {
    const job = await prisma.processingJob.findUnique({
      where: { id: jobId },
      include: { document: true, user: true },
    });
    if (!job) return;
    const { document, user } = job;

    const ctx: JobContext = {
      job,
      document,
      user,
      settings: await loadSettings(user.id, user),
      stages: initialStages(),
      text: '',
      cachedExtraction: null,
      pageCount: document.pageCount,
      wasOcr: false,
      documentType: document.documentType,
      classificationConfidence: document.classificationConfidence,
      classificationReason: document.classificationReason,
      classificationSource: document.classificationSource,
      classificationNeedsReview: document.classificationNeedsReview,
      classificationMeta:
        document.classificationMeta && typeof document.classificationMeta === 'object'
          ? (document.classificationMeta as Record<string, unknown>)
          : null,
      vendor: document.vendor,
      documentNumber: document.documentNumber,
      summary: '',
      aiResult: null,
      outcome: null,
    };

    const startedAt = Date.now();
    const docName = document.name;
    const meta = (extra: Record<string, unknown> = {}) => ({ documentName: docName, ...extra });

    try {
      const filePath = path.resolve(env.uploadDir, document.storagePath);
      let buffer: Buffer | null = null;

      // 1. Ingestion
      await this.runStage(ctx, 'ingestion', async () => {
        await prisma.document.update({
          where: { id: document.id },
          data: { status: 'processing', errorMessage: null, processingStartedAt: new Date() },
        });
        buffer = await fs.readFile(filePath);
        return {
          output: { checksum: document.checksum.slice(0, 12), sizeBytes: buffer.length },
          messages: [
            {
              level: 'info',
              text: `File checksum ${document.checksum.slice(0, 12)} registered. Immutable copy available at version 1.`,
            },
          ],
        };
      });
      if (!buffer) throw new Error('Stored document file is missing.');
      const fileBuffer: Buffer = buffer;

      // 2. Pre-flight validation
      await this.runStage(ctx, 'preflight', async () => {
        const detected = await fileTypeFromBuffer(fileBuffer);
        if (!detected || detected.mime !== document.mimeType) {
          throw new Error('File signature does not match the stored document type.');
        }
        if (fileBuffer.length === 0) throw new Error('Document file is empty.');
        return {
          output: { mimeType: detected.mime, sizeBytes: fileBuffer.length },
          messages: [
            {
              level: 'info',
              text: `File signature confirmed (${detected.mime}, ${(fileBuffer.length / 1024).toFixed(0)} KB). Pre-flight checks passed.`,
            },
          ],
        };
      });

      let usesVision = document.mimeType.startsWith('image/');

      // 3. Classification
      await this.runStage(ctx, 'classification', async () => {
        let previewText = '';
        if (document.mimeType === 'application/pdf' || document.mimeType.includes('wordprocessingml')) {
          const preview = await extractDocumentText({ buffer: fileBuffer, mimeType: document.mimeType });
          ctx.cachedExtraction = preview;
          previewText = preview.text;
          ctx.pageCount = preview.pages;
        }
        const attachment = this.buildAttachment(fileBuffer, document.mimeType, previewText);
        usesVision = Boolean(attachment);

        if (!ctx.settings.processing.autoClassify) {
          const decision = resolveClassification({ text: previewText, ai: null });
          ctx.documentType = decision.documentType !== 'Other' ? decision.documentType : inferTypeFromName(document.name);
          ctx.classificationConfidence = decision.confidence;
          ctx.classificationReason = decision.reason;
          ctx.classificationSource = decision.source;
          ctx.classificationNeedsReview = decision.needsReview;
          ctx.classificationMeta = {
            aiPrediction: null,
            topRuleMatch: decision.topRuleMatch,
            indicatorsMatched: decision.indicatorsMatched,
            conflictDetected: decision.conflictDetected,
          };
          await prisma.document.update({
            where: { id: document.id },
            data: {
              documentType: ctx.documentType,
              classificationConfidence: ctx.classificationConfidence,
              classificationReason: ctx.classificationReason,
              classificationSource: ctx.classificationSource,
              classificationNeedsReview: ctx.classificationNeedsReview,
              classificationMeta: ctx.classificationMeta as Prisma.InputJsonValue,
            },
          });
          return {
            status: decision.needsReview ? ('warning' as const) : ('completed' as const),
            output: {
              documentType: ctx.documentType,
              confidence: ctx.classificationConfidence,
              source: ctx.classificationSource,
              needsReview: ctx.classificationNeedsReview,
              indicatorsMatched: decision.indicatorsMatched,
            },
            messages: [
              {
                level: decision.needsReview ? ('warning' as const) : ('info' as const),
                text: `Automatic AI classification is disabled. Classified as ${ctx.documentType}. ${decision.reason}`,
              },
            ],
          };
        }

        if (!isGeminiConfigured()) {
          throw new Error('Gemini API key is not configured on the server. Set GEMINI_API_KEY and retry.');
        }

        const classifyRetries: RecordedRetryEvent[] = [];
        const aiClassification = await classifyDocument({
          text: previewText,
          attachment,
          onRetry: (event) => recordRetryEvent(classifyRetries, event),
        });
        const decision = resolveClassification({ text: previewText, ai: aiClassification });
        const classifyMeta = aiClassification.meta;

        ctx.documentType = decision.documentType;
        ctx.classificationConfidence = decision.confidence;
        ctx.classificationReason = decision.reason;
        ctx.classificationSource = decision.source;
        ctx.classificationNeedsReview = decision.needsReview;
        ctx.classificationMeta = {
          aiPrediction: decision.aiPrediction,
          topRuleMatch: decision.topRuleMatch,
          indicatorsMatched: decision.indicatorsMatched,
          conflictDetected: decision.conflictDetected,
          ...(classifyMeta ? { modelUsed: classifyMeta.modelUsed, fallbackUsed: classifyMeta.fallbackUsed } : {}),
        };
        ctx.vendor = cleanDbText(aiClassification.vendor);
        ctx.documentNumber = cleanDbText(aiClassification.documentNumber);
        ctx.summary = cleanDbString(aiClassification.summary ?? '');

        await this.ensureDocumentExists(document.id);
        await prisma.document.update({
          where: { id: document.id },
          data: {
            documentType: ctx.documentType,
            classificationConfidence: ctx.classificationConfidence,
            classificationReason: cleanDbText(ctx.classificationReason),
            classificationSource: ctx.classificationSource,
            classificationNeedsReview: ctx.classificationNeedsReview,
            classificationMeta: cleanDbJson(ctx.classificationMeta) as Prisma.InputJsonValue,
            vendor: ctx.vendor,
            documentNumber: ctx.documentNumber,
            status: 'processing',
          },
        });
        await recordActivity(prisma, {
          userId: user.id,
          documentId: document.id,
          kind: 'classification',
          action: 'document.classified',
          title: decision.needsReview ? 'Classification needs confirmation' : 'Document classified',
          detail: `Classified as ${ctx.documentType} with ${decision.confidence.toFixed(1)}% confidence (${decision.source})${ctx.vendor ? ` · ${ctx.vendor}` : ''}.`,
          metadata: meta({
            documentType: ctx.documentType,
            confidence: decision.confidence,
            source: decision.source,
            needsReview: decision.needsReview,
            modelUsed: classifyMeta?.modelUsed ?? getGeminiModel(),
            ...(classifyMeta?.fallbackUsed ? { fallbackUsed: true } : {}),
            ...(classifyRetries.length > 0 ? { retries: classifyRetries.length } : {}),
          }),
        });
        return {
          status: decision.needsReview ? ('warning' as const) : ('completed' as const),
          output: {
            documentType: ctx.documentType,
            confidence: decision.confidence,
            source: decision.source,
            primaryModel: classifyMeta?.primaryModel ?? getGeminiModel(),
            fallbackModel: classifyMeta?.fallbackModel ?? getGeminiFallbackModel(),
            modelUsed: classifyMeta?.modelUsed ?? getGeminiModel(),
            model: classifyMeta?.modelUsed ?? getGeminiModel(),
            fallbackUsed: classifyMeta?.fallbackUsed ?? false,
            attempts: classifyMeta?.attempts ?? classifyRetries.length + 1,
            retryDurationMs: classifyMeta?.retryDurationMs ?? classifyRetries.reduce((s, r) => s + r.delayMs, 0),
            finalOutcome: classifyMeta?.finalOutcome ?? 'success',
            responseStatus: classifyMeta?.responseStatus ?? 200,
            extractionMethod: classifyMeta?.extractionMethod ?? 'ai',
            ...(classifyMeta?.recoveredFromErrorCode
              ? {
                  recoveredFromErrorCode: classifyMeta.recoveredFromErrorCode,
                  recoveredFromHttpStatus: classifyMeta.recoveredFromHttpStatus,
                }
              : {}),
            needsReview: decision.needsReview,
            conflictDetected: decision.conflictDetected,
            indicatorsMatched: decision.indicatorsMatched,
            reason: decision.reason,
            retries: classifyRetries,
          },
          messages: [
            ...classifyRetries.map(retryEventToMessage),
            {
              level: decision.needsReview ? ('warning' as const) : ('info' as const),
              text: `Classified as ${ctx.documentType} (${decision.confidence.toFixed(1)}% confidence · ${decision.source})${ctx.vendor ? ` · ${ctx.vendor}` : ''}.`,
            },
            ...(decision.reason
              ? [{ level: decision.needsReview ? ('warning' as const) : ('info' as const), text: decision.reason }]
              : []),
          ],
        };
      });

      // 4. OCR / text layer
      await this.runStage(ctx, 'ocr', async () => {
        const extracted =
          ctx.cachedExtraction ?? (await extractDocumentText({ buffer: fileBuffer, mimeType: document.mimeType }));
        // Text is already sanitized at extraction source; sanitize defensively at the DB persistence boundary too.
        const safeText = cleanDbText(extracted.text) ?? '';
        ctx.text = safeText;
        ctx.pageCount = Math.max(ctx.pageCount, extracted.pages);
        ctx.wasOcr = extracted.usedOcr;
        usesVision = Boolean(this.buildAttachment(fileBuffer, document.mimeType, ctx.text));
        await prisma.document.update({
          where: { id: document.id },
          data: { textContent: ctx.text || null, pageCount: ctx.pageCount },
        });
        const pageErrors = extracted.pageResults.filter((p) => Boolean(p.error));
        const sanitizedRemoved = extracted.sanitization?.totalRemoved ?? 0;
        let message: string;
        if (extracted.method === 'pdf-text') {
          message = `Text layer built from PDF (${ctx.text.length.toLocaleString()} characters, ${ctx.pageCount} page${ctx.pageCount === 1 ? '' : 's'}).`;
        } else if (extracted.method === 'docx') {
          message = `Text extracted from DOCX (${ctx.text.length.toLocaleString()} characters).`;
        } else if (extracted.method === 'ocr') {
          message = `OCR completed on image (${ctx.text.length.toLocaleString()} characters recognised).`;
        } else {
          message = `No embedded text layer found. ${ctx.pageCount} page${ctx.pageCount === 1 ? '' : 's'} will be read by AI vision.`;
        }
        const stageMessages: StageMessage[] = [{ level: 'info', text: message }];
        if (sanitizedRemoved > 0) {
          stageMessages.push({
            level: 'warning',
            text: `Removed ${sanitizedRemoved} invalid control/encoding character${sanitizedRemoved === 1 ? '' : 's'} (e.g. PDF NUL bytes) to ensure UTF-8 database compatibility.`,
          });
        }
        for (const pageErr of pageErrors) {
          stageMessages.push({
            level: 'warning',
            text: `Page ${pageErr.pageNumber} text extraction warning: ${pageErr.error}`,
          });
        }
        await recordActivity(prisma, {
          userId: user.id,
          documentId: document.id,
          kind: 'ocr',
          action: 'ocr.completed',
          title: extracted.usedOcr ? 'OCR completed' : 'Text layer ready',
          detail: message,
          metadata: meta({
            method: extracted.method,
            textLength: ctx.text.length,
            pages: ctx.pageCount,
            ...(sanitizedRemoved > 0 ? { sanitizedCharactersRemoved: sanitizedRemoved } : {}),
            ...(pageErrors.length > 0 ? { pageErrors: pageErrors.length } : {}),
          }),
        });
        return {
          status: pageErrors.length > 0 ? ('warning' as const) : ('completed' as const),
          output: {
            method: extracted.method,
            textLength: ctx.text.length,
            pages: ctx.pageCount,
            usedOcr: extracted.usedOcr,
            pageSummaries: extracted.pageResults.map((p) => ({
              page: p.pageNumber,
              charCount: p.charCount,
              ...(p.sanitizedRemoved > 0 ? { sanitizedRemoved: p.sanitizedRemoved } : {}),
              ...(p.error ? { error: p.error } : {}),
            })),
            ...(sanitizedRemoved > 0 ? { sanitizedCharactersRemoved: sanitizedRemoved } : {}),
          },
          messages: stageMessages,
        };
      });

      // 5. AI data extraction
      await this.runStage(ctx, 'extraction', async () => {
        if (!isGeminiConfigured()) {
          throw new Error('Gemini API key is not configured on the server. Set GEMINI_API_KEY and retry.');
        }
        const attachment = usesVision ? this.buildAttachment(fileBuffer, document.mimeType, ctx.text) : undefined;
        const extractRetries: RecordedRetryEvent[] = [];
        ctx.aiResult = await extractDocument({
          documentType: ctx.documentType,
          text: ctx.text,
          attachment,
          onRetry: (event) => recordRetryEvent(extractRetries, event),
        });
        const extractMeta = ctx.aiResult.meta;
        if (!ctx.aiResult.summary && ctx.summary) ctx.aiResult.summary = ctx.summary;
        const withValues = ctx.aiResult.fields.filter((field) => field.value !== null);
        const avg =
          withValues.length > 0
            ? withValues.reduce((sum, field) => sum + field.confidence, 0) / withValues.length
            : 0;
        return {
          output: {
            primaryModel: extractMeta?.primaryModel ?? getGeminiModel(),
            fallbackModel: extractMeta?.fallbackModel ?? getGeminiFallbackModel(),
            modelUsed: extractMeta?.modelUsed ?? getGeminiModel(),
            model: extractMeta?.modelUsed ?? getGeminiModel(),
            fallbackUsed: extractMeta?.fallbackUsed ?? false,
            attempts: extractMeta?.attempts ?? extractRetries.length + 1,
            retryDurationMs: extractMeta?.retryDurationMs ?? extractRetries.reduce((s, r) => s + r.delayMs, 0),
            finalOutcome: extractMeta?.finalOutcome ?? 'success',
            responseStatus: extractMeta?.responseStatus ?? 200,
            extractionMethod: extractMeta?.extractionMethod ?? 'ai',
            ...(extractMeta?.recoveredFromErrorCode
              ? {
                  recoveredFromErrorCode: extractMeta.recoveredFromErrorCode,
                  recoveredFromHttpStatus: extractMeta.recoveredFromHttpStatus,
                }
              : {}),
            documentType: ctx.documentType,
            extractedCount: withValues.length,
            totalFields: ctx.aiResult.fields.length,
            averageConfidence: Math.round(avg * 10) / 10,
            missingFields: ctx.aiResult.missingFields.length,
            retries: extractRetries,
          },
          messages: [
            ...extractRetries.map(retryEventToMessage),
            {
              level: 'info',
              text: `${withValues.length} of ${ctx.aiResult.fields.length} fields extracted with ${avg.toFixed(1)}% average confidence${extractMeta?.fallbackUsed ? ` (fallback model ${extractMeta.modelUsed})` : ''}.`,
            },
          ],
        };
      });

      // 6. Deduplication
      await this.runStage(ctx, 'deduplication', async () => {
        const threshold = duplicateThreshold(ctx.settings.processing.duplicateSensitivity);
        const others = await prisma.document.findMany({
          where: { userId: user.id, id: { not: document.id } },
          select: { id: true, name: true, checksum: true, textContent: true },
          orderBy: { createdAt: 'desc' },
          take: 50,
        });
        const exact = others.find((other) => other.checksum === document.checksum);
        let best: { id: string; name: string; score: number } | null = null;
        if (!exact && ctx.text.length > 40) {
          for (const other of others) {
            if (!other.textContent || other.textContent.length < 40) continue;
            const score = similarity(ctx.text, other.textContent);
            if (!best || score > best.score) best = { id: other.id, name: other.name, score };
          }
        }
        if (exact) {
          const detail = `Exact duplicate of ${exact.name} (identical checksum ${document.checksum.slice(0, 12)}). Flagged for confirmation.`;
          await recordActivity(prisma, {
            userId: user.id,
            documentId: document.id,
            kind: 'duplicate',
            action: 'duplicate.detected',
            title: 'Exact duplicate detected',
            detail,
            metadata: meta({ similarity: 100, verdict: 'exact', otherDocumentId: exact.id, otherDocumentName: exact.name }),
          });
          return { status: 'warning' as const, messages: [{ level: 'warning' as const, text: detail }] };
        }
        if (best && best.score >= threshold) {
          const pct = Math.round(best.score * 100);
          const detail = `${pct}% text similarity with ${best.name}. Above the ${Math.round(threshold * 100)}% threshold; confirm before release.`;
          await recordActivity(prisma, {
            userId: user.id,
            documentId: document.id,
            kind: 'duplicate',
            action: 'duplicate.detected',
            title: 'Near duplicate detected',
            detail,
            metadata: meta({ similarity: pct, verdict: 'near', otherDocumentId: best.id, otherDocumentName: best.name }),
          });
          return { status: 'warning' as const, messages: [{ level: 'warning' as const, text: detail }] };
        }
        const detail = best
          ? `Compared against ${others.length} workspace document${others.length === 1 ? '' : 's'}. Highest similarity ${Math.round(best.score * 100)}% (${best.name}) is below the ${Math.round(threshold * 100)}% threshold.`
          : `Compared against ${others.length} workspace document${others.length === 1 ? '' : 's'}. No blocking duplicate found.`;
        return { messages: [{ level: 'info', text: detail }] };
      });

      // 7. Validation
      await this.runStage(ctx, 'pii', async () => {
        const ai = ctx.aiResult as AiExtractionResponse;
        ctx.outcome = validateFields({
          documentType: ctx.documentType,
          fields: ai.fields,
          suspiciousValues: ai.suspiciousValues,
          confidenceThreshold: ctx.settings.processing.confidenceThreshold,
        });
        const outcome = ctx.outcome;
        return {
          messages: [
            {
              level: 'info',
              text: `Validation finished: ${outcome.flaggedCount} of ${outcome.fields.length} fields flagged (${outcome.errorsCount} errors, ${outcome.warningsCount} warnings). Threshold ${ctx.settings.processing.confidenceThreshold}%.`,
            },
          ],
        };
      });

      // 8. Cross-document comparison
      await this.runStage(ctx, 'comparison', async () => {
        const outcome = ctx.outcome as ValidationOutcome;
        if (!ctx.vendor) {
          return { messages: [{ level: 'info', text: 'No vendor identified, so no related documents were compared.' }] };
        }
        const relatedDocs = await prisma.document.findMany({
          where: {
            userId: user.id,
            id: { not: document.id },
            vendor: { equals: ctx.vendor, mode: 'insensitive' },
            status: { in: ['completed', 'requires_review'] },
          },
          include: {
            extractions: { orderBy: { version: 'desc' }, take: 1, include: { fields: true } },
          },
          take: 5,
        });
        const currentTax = outcome.fields.find((field) => ['vendor_tax_id', 'tax_id'].includes(field.fieldKey))?.value;
        let conflicts = 0;
        for (const related of relatedDocs) {
          const relatedFields = related.extractions[0]?.fields ?? [];
          const relatedTax = relatedFields.find((field) => ['vendor_tax_id', 'tax_id'].includes(field.fieldKey))?.value;
          if (currentTax && relatedTax && currentTax.toUpperCase() !== relatedTax.toUpperCase()) {
            conflicts += 1;
            const taxDraft = outcome.fields.find((field) => ['vendor_tax_id', 'tax_id'].includes(field.fieldKey));
            if (taxDraft && taxDraft.status === 'validated') {
              taxDraft.status = 'warning';
              taxDraft.note =
                taxDraft.note ??
                `Tax identifier differs from related document ${related.name} (${relatedTax}).`;
              taxDraft.suggestedValue = relatedTax;
            }
          }
        }
        if (conflicts > 0) {
          outcome.flaggedCount = outcome.fields.filter(
            (field) => field.status === 'warning' || field.status === 'error' || field.status === 'missing',
          ).length;
          if (outcome.verification === 'passed') outcome.verification = 'flagged';
          outcome.documentStatus = 'requires_review';
          if (outcome.errorsCount === 0 && outcome.warningsCount === 0) outcome.warningsCount = conflicts;
        }
        return {
          status: conflicts > 0 ? ('warning' as const) : undefined,
          messages: [
            conflicts > 0
              ? {
                  level: 'warning' as const,
                  text: `Compared with ${relatedDocs.length} related document${relatedDocs.length === 1 ? '' : 's'} from ${ctx.vendor}. ${conflicts} conflicting tax identifier${conflicts === 1 ? '' : 's'} flagged.`,
                }
              : {
                  level: 'info' as const,
                  text:
                    relatedDocs.length > 0
                      ? `Shared fields reconciled with ${relatedDocs.length} related document${relatedDocs.length === 1 ? '' : 's'} from ${ctx.vendor}.`
                      : 'No related documents from the same vendor were found for comparison.',
                },
          ],
        };
      });

      // 9. Targeted retry for low-confidence fields
      await this.runStage(ctx, 'retry', async () => {
        const outcome = ctx.outcome as ValidationOutcome;
        const ai = ctx.aiResult as AiExtractionResponse;
        const lowConfidence = outcome.fields.filter(
          (field) => field.value !== null && field.status === 'warning' && field.confidence < ctx.settings.processing.confidenceThreshold,
        );
        if (
          !ctx.settings.processing.targetedRetry ||
          ctx.settings.processing.retryAttempts < 1 ||
          lowConfidence.length === 0 ||
          !isGeminiConfigured()
        ) {
          return {
            messages: [
              {
                level: 'info',
                text:
                  lowConfidence.length === 0
                    ? 'No retry required. No low-confidence fields were found.'
                    : 'Targeted retry is disabled in settings, so low-confidence fields were kept as flagged.',
              },
            ],
          };
        }
        const attachment = usesVision ? this.buildAttachment(fileBuffer, document.mimeType, ctx.text) : undefined;
        const retryEvents: RecordedRetryEvent[] = [];
        const lowConfidenceKeys = lowConfidence.map((field) => field.fieldKey);
        const primaryModel = getGeminiModel();
        const fallbackModel = getGeminiFallbackModel();
        let retryResult: AiExtractionResponse;
        try {
          retryResult = await extractDocument({
            documentType: ctx.documentType,
            text: ctx.text,
            attachment,
            extraInstruction: `This is a careful second pass. Re-read the document and focus on these fields: ${lowConfidenceKeys.join(', ')}. Only return a value if it is clearly visible in the document.`,
            onRetry: (event) => recordRetryEvent(retryEvents, event),
          });
        } catch (retryError) {
          // Do NOT fail the pipeline solely because Stage 9 targeted retry is unavailable.
          // Preserve all previously extracted data and route unresolved fields to Human Review.
          const errDetails =
            retryError instanceof AppError && retryError.details && typeof retryError.details === 'object'
              ? (retryError.details as Record<string, unknown>)
              : {};
          const errorCategory =
            (typeof errDetails.errorCategory === 'string' && errDetails.errorCategory) ||
            (retryError instanceof AppError ? retryError.code : 'AI_REQUEST_FAILED');
          const httpStatus =
            typeof errDetails.httpStatus === 'number'
              ? errDetails.httpStatus
              : retryError instanceof AppError
                ? retryError.status
                : undefined;
          const attempts =
            typeof errDetails.attempts === 'number' ? errDetails.attempts : retryEvents.length + 1;
          const retryDurationMs =
            typeof errDetails.retryDurationMs === 'number'
              ? errDetails.retryDurationMs
              : retryEvents.reduce((sum, event) => sum + event.delayMs, 0);
          const fallbackUsed = Boolean(errDetails.fallbackUsed) || retryEvents.some((e) => e.switchedToFallback);
          const safeErrorMessage = cleanDbString(
            retryError instanceof Error ? retryError.message : 'Targeted retry could not complete.',
          );

          const unresolvedSet = new Set(lowConfidenceKeys);
          for (const field of outcome.fields) {
            if (unresolvedSet.has(field.fieldKey)) {
              if (field.status === 'validated' || field.status === 'pending') {
                field.status = 'warning';
              }
              const retryNote = 'Targeted retry unavailable; preserved original extraction for human review.';
              field.note = field.note
                ? field.note.includes('Targeted retry unavailable')
                  ? field.note
                  : `${field.note} ${retryNote}`
                : retryNote;
            }
          }
          outcome.flaggedCount = outcome.fields.filter(
            (f) => f.status === 'warning' || f.status === 'error' || f.status === 'missing',
          ).length;
          outcome.warningsCount = Math.max(
            outcome.warningsCount,
            outcome.fields.filter((f) => f.status === 'warning').length,
          );
          if (outcome.verification === 'passed') outcome.verification = 'flagged';
          outcome.documentStatus = 'requires_review';

          const preservedFieldsCount = ai.fields.filter((f) => f.value !== null).length;
          logger.warn('Stage 9 targeted retry failed; preserving extracted data and continuing to Human Review', {
            jobId: job.id,
            documentId: document.id,
            primaryModel,
            fallbackModel,
            fallbackUsed,
            httpStatus,
            errorCategory,
            attempts,
            retryDurationMs,
            preservedFieldsCount,
            unresolvedFields: lowConfidenceKeys,
          });

          return {
            status: 'warning' as const,
            output: {
              primaryModel,
              fallbackModel,
              modelUsed: null,
              fallbackUsed,
              httpStatus: httpStatus ?? null,
              errorCategory,
              attempts,
              retryDurationMs,
              finalOutcome: 'continued_to_review',
              retriedFields: lowConfidenceKeys,
              unresolvedFields: lowConfidenceKeys,
              improvedCount: 0,
              preservedFieldsCount,
              error: safeErrorMessage,
              retries: retryEvents,
            },
            messages: [
              ...retryEvents.map(retryEventToMessage),
              {
                level: 'warning' as const,
                text: `Targeted retry could not complete (${errorCategory}${httpStatus ? ` · HTTP ${httpStatus}` : ''}). Preserved ${preservedFieldsCount} previously extracted field${preservedFieldsCount === 1 ? '' : 's'} and routed ${lowConfidenceKeys.length} unresolved field${lowConfidenceKeys.length === 1 ? '' : 's'} to Human Review.`,
              },
            ],
          };
        }

        const retryMeta = retryResult.meta;
        const retryByKey = new Map(retryResult.fields.map((field) => [field.key, field]));
        const improvedFields: Array<{
          key: string;
          previousConfidence: number;
          newConfidence: number;
          improvedBy: 'ai';
        }> = [];
        const mergedFields: RawFieldInput[] = ai.fields.map((field) => {
          const better = retryByKey.get(field.key);
          if (
            better &&
            better.value !== null &&
            (field.value === null || better.confidence > field.confidence + 1)
          ) {
            improvedFields.push({
              key: field.key,
              previousConfidence: field.confidence,
              newConfidence: better.confidence,
              improvedBy: 'ai',
            });
            return { ...better };
          }
          return field;
        });
        ai.fields = mergedFields;
        ctx.outcome = validateFields({
          documentType: ctx.documentType,
          fields: mergedFields,
          suspiciousValues: ai.suspiciousValues,
          confidenceThreshold: ctx.settings.processing.confidenceThreshold,
        });
        return {
          output: {
            primaryModel: retryMeta?.primaryModel ?? primaryModel,
            fallbackModel: retryMeta?.fallbackModel ?? fallbackModel,
            modelUsed: retryMeta?.modelUsed ?? primaryModel,
            fallbackUsed: retryMeta?.fallbackUsed ?? false,
            attempts: retryMeta?.attempts ?? retryEvents.length + 1,
            retryDurationMs: retryMeta?.retryDurationMs ?? retryEvents.reduce((s, r) => s + r.delayMs, 0),
            finalOutcome: retryMeta?.finalOutcome ?? 'success',
            responseStatus: retryMeta?.responseStatus ?? 200,
            extractionMethod: retryMeta?.extractionMethod ?? 'ai',
            ...(retryMeta?.recoveredFromErrorCode
              ? {
                  recoveredFromErrorCode: retryMeta.recoveredFromErrorCode,
                  recoveredFromHttpStatus: retryMeta.recoveredFromHttpStatus,
                }
              : {}),
            retriedFields: lowConfidenceKeys,
            improvedCount: improvedFields.length,
            improvedFields,
            retries: retryEvents,
          },
          messages: [
            ...retryEvents.map(retryEventToMessage),
            {
              level: 'info',
              text: `Targeted retry received a valid AI response (${retryMeta?.modelUsed ?? primaryModel}) for ${lowConfidence.length} low-confidence field${lowConfidence.length === 1 ? '' : 's'}. ${improvedFields.length} field${improvedFields.length === 1 ? '' : 's'} improved by AI and were re-validated${retryMeta?.fallbackUsed ? ` (fallback model ${retryMeta.modelUsed})` : ''}.`,
            },
          ],
        };
      });

      // 10. Human review routing
      await this.runStage(ctx, 'review', async () => {
        const outcome = ctx.outcome as ValidationOutcome;
        const messages: StageMessage[] = [];
        let needsHumanReview = false;

        if (outcome.flaggedCount > 0) {
          needsHumanReview = true;
          messages.push(
            {
              level: 'warning' as const,
              text: `${outcome.flaggedCount} field${outcome.flaggedCount === 1 ? '' : 's'} need reviewer confirmation before release.`,
            },
            {
              level: 'info' as const,
              text: 'Source evidence is attached to each flagged field in the Review Center.',
            },
          );
        }
        if (ctx.classificationNeedsReview) {
          needsHumanReview = true;
          if (outcome.verification === 'passed') outcome.verification = 'flagged';
          outcome.documentStatus = 'requires_review';
          messages.push({
            level: 'warning' as const,
            text: `Document category "${ctx.documentType}" has low confidence or conflicting indicators and needs human confirmation.`,
          });
        }
        if (needsHumanReview) {
          return {
            status: 'warning' as const,
            output: {
              flaggedCount: outcome.flaggedCount,
              classificationNeedsReview: ctx.classificationNeedsReview,
            },
            messages,
          };
        }
        return {
          output: { flaggedCount: 0, classificationNeedsReview: false },
          messages: [
            { level: 'info' as const, text: 'No exceptions were raised. Human review was not required.' },
          ],
        };
      });

      // 11. Final verification and persistence
      await this.runStage(ctx, 'verification', async () => {
        const outcome = ctx.outcome as ValidationOutcome;
        const ai = ctx.aiResult as AiExtractionResponse;
        const durationMs = Math.max(1, Date.now() - startedAt);
        const amountValue = outcome.fields.find((field) =>
          ['total_amount', 'declared_value', 'total_value', 'closing_balance'].includes(field.fieldKey),
        )?.value;
        const amount = stripToNumber(amountValue);
        const actualModel = ai.meta?.modelUsed ?? getGeminiModel();
        let extractionVersion = 1;

        const safeText = cleanDbText(ctx.text);
        const safeVendor = cleanDbText(ctx.vendor);
        const safeDocNumber = cleanDbText(ctx.documentNumber);
        const safeSummary = cleanDbText(ai.summary || ctx.summary || null);
        const safeReason = cleanDbText(ctx.classificationReason);

        const needsReview = outcome.flaggedCount > 0 || ctx.classificationNeedsReview;
        const workflowState = needsReview ? 'PENDING_REVIEW' : 'APPROVED';
        const now = new Date();

        await prisma.$transaction(async (tx) => {
          const latest = await tx.extractionResult.findFirst({
            where: { documentId: document.id },
            orderBy: { version: 'desc' },
            select: { version: true },
          });
          const version = (latest?.version ?? 0) + 1;
          extractionVersion = version;

          const extraction = await tx.extractionResult.create({
            data: {
              documentId: document.id,
              version,
              documentType: ctx.documentType,
              model: actualModel,
              summary: safeSummary,
              rawText: safeText || null,
              rawOutput: ai.rawOutput ? (cleanDbJson(ai.rawOutput) as Prisma.InputJsonValue) : Prisma.JsonNull,
              textLength: (safeText ?? '').length,
              averageConfidence: outcome.averageConfidence,
              flaggedCount: outcome.flaggedCount,
              missingFields: cleanDbJson(ai.missingFields) as Prisma.InputJsonValue,
              suspiciousValues: cleanDbJson(ai.suspiciousValues) as Prisma.InputJsonValue,
              fields: {
                create: outcome.fields.map((field: FieldDraft) => {
                  const isFlagged =
                    field.status === 'warning' || field.status === 'error' || field.status === 'missing';
                  return {
                    fieldKey: cleanDbString(field.fieldKey),
                    label: cleanDbString(field.label),
                    groupName: cleanDbString(field.groupName),
                    value: cleanDbText(field.value),
                    originalValue: cleanDbText(field.value),
                    reviewStatus: isFlagged ? 'pending' : 'not_required',
                    confidence: field.confidence,
                    status: field.status,
                    evidence: cleanDbText(field.evidence),
                    page: field.page,
                    regionId: field.regionId,
                    suggestedValue: cleanDbText(field.suggestedValue),
                    note: cleanDbText(field.note),
                    orderIndex: field.orderIndex,
                  };
                }),
              },
            },
          });

          if (outcome.results.length > 0) {
            await tx.validationResult.createMany({
              data: outcome.results.map((result) => ({
                documentId: document.id,
                extractionId: extraction.id,
                rule: cleanDbString(result.rule),
                fieldKey: cleanDbText(result.fieldKey),
                severity: result.severity,
                passed: result.passed,
                message: cleanDbString(result.message),
              })),
            });
          }

          await tx.document.update({
            where: { id: document.id },
            data: {
              documentType: ctx.documentType,
              classificationConfidence: ctx.classificationConfidence,
              classificationReason: safeReason,
              classificationSource: ctx.classificationSource,
              classificationNeedsReview: ctx.classificationNeedsReview,
              classificationMeta: ctx.classificationMeta
                ? (cleanDbJson(ctx.classificationMeta) as Prisma.InputJsonValue)
                : Prisma.JsonNull,
              status: outcome.documentStatus,
              verification: outcome.verification,
              workflowState,
              approvedBy: null,
              approvedAt: null,
              finalVerifiedAt: needsReview ? null : now,
              confidence: outcome.averageConfidence,
              vendor: safeVendor,
              documentNumber: safeDocNumber,
              amount,
              textContent: safeText || null,
              pageCount: ctx.pageCount,
              errorMessage: null,
              processingFinishedAt: now,
            },
          });

          await recordActivity(tx, {
            userId: user.id,
            documentId: document.id,
            kind: 'extraction',
            action: 'extraction.completed',
            title: 'Data extraction completed',
            detail: `${outcome.fields.length} structured fields extracted with ${outcome.averageConfidence.toFixed(1)}% average confidence (version ${version}).`,
            metadata: meta({ version, model: actualModel, ...(ai.meta?.fallbackUsed ? { fallbackUsed: true } : {}) }),
          });

          await recordActivity(tx, {
            userId: user.id,
            documentId: document.id,
            kind: needsReview ? 'review' : 'validation',
            action: needsReview ? 'processing.completed_pending_review' : 'verification.sealed',
            title: needsReview ? 'Processing completed · awaiting review' : 'Final verification sealed',
            detail:
              outcome.flaggedCount > 0
                ? `Processing finished with ${outcome.flaggedCount} of ${outcome.fields.length} fields awaiting human review. Document is PENDING_REVIEW and not finally approved.`
                : ctx.classificationNeedsReview
                  ? `Processing finished. Document category "${ctx.documentType}" needs human confirmation before final verification seal.`
                  : `All ${outcome.fields.length} fields passed validation. Final verification sealed (APPROVED).`,
            metadata: meta({
              auditType: needsReview ? 'processing_audit' : 'final_approval_seal',
              workflowState,
              flaggedCount: outcome.flaggedCount,
              classificationNeedsReview: ctx.classificationNeedsReview,
              verification: outcome.verification,
            }),
          });
        });

        return {
          status: needsReview ? ('warning' as const) : ('completed' as const),
          output: {
            extractionVersion,
            modelUsed: actualModel,
            fallbackUsed: ai.meta?.fallbackUsed ?? false,
            documentStatus: outcome.documentStatus,
            workflowState,
            processingCompleted: true,
            finalApprovalSealed: !needsReview,
            auditType: needsReview ? 'processing_audit' : 'final_approval_seal',
            verification: outcome.verification,
            averageConfidence: outcome.averageConfidence,
            flaggedCount: outcome.flaggedCount,
            classificationNeedsReview: ctx.classificationNeedsReview,
          },
          messages: needsReview
            ? [
                {
                  level: 'warning' as const,
                  text: `Processing completed in ${(durationMs / 1000).toFixed(1)} s — awaiting human approval (${outcome.flaggedCount} flagged field${outcome.flaggedCount === 1 ? '' : 's'}).`,
                },
                {
                  level: 'info' as const,
                  text: 'Processing audit recorded. Final verification seal is blocked until all required reviews are resolved.',
                },
              ]
            : [
                {
                  level: 'info' as const,
                  text: `Final verification completed and sealed in ${(durationMs / 1000).toFixed(1)} s. Audit trail recorded.`,
                },
              ],
        };
      });

      // Mark job completed only AFTER verification stage's own completion state is written.
      await this.ensureDocumentExists(document.id);
      const totalDurationMs = Math.max(1, Date.now() - startedAt);
      await prisma.processingJob.update({
        where: { id: job.id },
        data: {
          status: 'completed',
          stage: 'verification',
          progress: 100,
          stages: cleanDbJson(ctx.stages) as unknown as Prisma.InputJsonValue,
          finishedAt: new Date(),
          durationMs: totalDurationMs,
          error: null,
        },
      });
    } catch (error) {
      if (error instanceof DocumentDeletedError) {
        logger.info('Pipeline job aborted because document was deleted', {
          jobId: job.id,
          documentId: document.id,
        });
        return;
      }
      const prismaCode = (error as { code?: string })?.code;
      if (prismaCode === 'P2025' && this.cancelledDocuments.has(document.id)) {
        logger.info('Pipeline job stopped after document deletion', { jobId: job.id, documentId: document.id });
        return;
      }
      const message = cleanDbString(error instanceof Error ? error.message : 'Document processing failed.');
      const code = error instanceof AppError ? error.code : undefined;
      const failedStage = ctx.stages.find((stage) => stage.status === 'failed')?.id;
      const rawCause = error instanceof Error ? error.cause : undefined;
      const cause =
        rawCause instanceof Error
          ? cleanDbString(rawCause.message)
          : rawCause !== undefined
            ? cleanDbString(String(rawCause))
            : undefined;
      const durationMs = Math.max(1, Date.now() - startedAt);
      logger.error('Pipeline job failed', {
        jobId: job.id,
        documentId: document.id,
        stage: failedStage,
        code,
        message,
        ...(cause ? { cause } : {}),
      });
      try {
        const exists = await prisma.document.findUnique({ where: { id: document.id }, select: { id: true } });
        if (!exists) return;
        await prisma.$transaction(async (tx) => {
          await tx.processingJob.update({
            where: { id: job.id },
            data: {
              status: 'failed',
              error: message,
              stages: cleanDbJson(ctx.stages) as unknown as Prisma.InputJsonValue,
              finishedAt: new Date(),
              durationMs,
            },
          });
          await tx.document.update({
            where: { id: document.id },
            data: {
              status: 'failed',
              verification: 'failed',
              workflowState: 'VERIFICATION_FAILED',
              approvedBy: null,
              approvedAt: null,
              finalVerifiedAt: null,
              errorMessage: message,
              processingFinishedAt: new Date(),
            },
          });
          await recordActivity(tx, {
            userId: user.id,
            documentId: document.id,
            kind: 'validation',
            action: 'processing.failed',
            title: 'Processing failed',
            detail: message,
            metadata: meta({ jobId: job.id, stage: failedStage, code }),
          });
        });
      } catch (persistError) {
        logger.error('Could not persist pipeline failure', {
          jobId: job.id,
          message: persistError instanceof Error ? persistError.message : String(persistError),
        });
      }
    }
  }
}

export const pipelineWorker = new PipelineWorker();

export async function enqueueExtraction(options: {
  documentId: string;
  userId: string;
  trigger?: 'upload' | 'manual' | 'retry';
  ip?: string;
}) {
  const document = await prisma.document.findFirst({
    where: { id: options.documentId, userId: options.userId },
  });
  if (!document) throw notFound('Document not found');

  const active = await prisma.processingJob.findFirst({
    where: { documentId: document.id, status: { in: ['queued', 'processing'] } },
    orderBy: { createdAt: 'desc' },
  });
  if (active) return { job: active, alreadyRunning: true };

  const job = await prisma.$transaction(async (tx) => {
    const created = await tx.processingJob.create({
      data: {
        documentId: document.id,
        userId: options.userId,
        status: 'queued',
        stage: 'ingestion',
        progress: 0,
        stages: initialStages() as unknown as Prisma.InputJsonValue,
        attempts: 0,
      },
    });
    await tx.document.update({
      where: { id: document.id },
      data: {
        status: 'queued',
        verification: 'pending',
        workflowState: 'PROCESSING',
        approvedBy: null,
        approvedAt: null,
        finalVerifiedAt: null,
        errorMessage: null,
      },
    });
    await tx.auditLog.create({
      data: {
        userId: options.userId,
        documentId: document.id,
        action: options.trigger === 'manual' ? 'extraction.requested' : 'processing.queued',
        title: options.trigger === 'manual' ? 'Extraction requested' : 'Document queued for processing',
        detail:
          options.trigger === 'manual'
            ? 'Re-processing was requested by the user.'
            : 'Document accepted and queued for the processing pipeline.',
        ip: options.ip,
      },
    });
    return created;
  });

  pipelineWorker.kick();
  return { job, alreadyRunning: false };
}

export async function retryJob(jobId: string, userId: string) {
  const job = await prisma.processingJob.findFirst({ where: { id: jobId, userId } });
  if (!job) throw notFound('Processing job not found');
  if (job.status !== 'failed') throw conflict('Only failed jobs can be retried.');

  const active = await prisma.processingJob.findFirst({
    where: { documentId: job.documentId, status: { in: ['queued', 'processing'] }, id: { not: job.id } },
  });
  if (active) throw conflict('This document already has a job in progress.');

  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.processingJob.update({
      where: { id: job.id },
      data: {
        status: 'queued',
        stage: 'ingestion',
        progress: 0,
        stages: initialStages() as unknown as Prisma.InputJsonValue,
        error: null,
        startedAt: null,
        finishedAt: null,
        durationMs: null,
      },
    });
    await tx.document.update({
      where: { id: job.documentId },
      data: {
        status: 'queued',
        verification: 'pending',
        workflowState: 'PROCESSING',
        approvedBy: null,
        approvedAt: null,
        finalVerifiedAt: null,
        errorMessage: null,
      },
    });
    await tx.auditLog.create({
      data: {
        userId,
        documentId: job.documentId,
        action: 'processing.retried',
        title: 'Processing job retried',
        detail: `Retry requested for failed job ${job.id}.`,
      },
    });
    return next;
  });

  pipelineWorker.kick();
  return updated;
}

export async function listJobs(
  userId: string,
  query: { status?: string; documentId?: string; page: number; pageSize: number },
) {
  const where: Prisma.ProcessingJobWhereInput = { userId };
  if (query.status) where.status = query.status;
  if (query.documentId) where.documentId = query.documentId;
  const [total, jobs] = await Promise.all([
    prisma.processingJob.count({ where }),
    prisma.processingJob.findMany({
      where,
      include: { document: { select: { name: true, documentType: true, status: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return {
    total,
    page: query.page,
    pageSize: query.pageSize,
    items: jobs.map((job) => ({
      ...serializeJob(job),
      documentName: job.document.name,
      documentType: job.document.documentType,
      documentStatus: job.document.status,
    })),
  };
}

export async function getJob(userId: string, jobId: string) {
  const job = await prisma.processingJob.findFirst({
    where: { id: jobId, userId },
    include: { document: { select: { name: true, documentType: true, status: true } } },
  });
  if (!job) throw notFound('Processing job not found');
  return {
    ...serializeJob(job),
    documentName: job.document.name,
    documentType: job.document.documentType,
    documentStatus: job.document.status,
  };
}

export async function getLatestJobForDocument(userId: string, documentId: string) {
  const document = await prisma.document.findFirst({
    where: { id: documentId, userId },
    select: { id: true, name: true, status: true, documentType: true },
  });
  if (!document) throw notFound('Document not found');
  const job = await prisma.processingJob.findFirst({
    where: { documentId, userId },
    orderBy: { createdAt: 'desc' },
  });
  const history = await prisma.processingJob.findMany({
    where: { documentId, userId },
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: {
      id: true,
      status: true,
      stage: true,
      progress: true,
      error: true,
      durationMs: true,
      createdAt: true,
      finishedAt: true,
    },
  });
  return {
    documentId: document.id,
    documentName: document.name,
    documentStatus: document.status,
    job: job ? serializeJob(job) : null,
    stages: job ? ((job.stages as unknown as StageState[]) ?? []) : initialStages(),
    history: history.map((item) => ({
      ...item,
      createdAt: item.createdAt.toISOString(),
      finishedAt: item.finishedAt?.toISOString() ?? null,
    })),
  };
}
