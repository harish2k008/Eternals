import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { env } from '../config/env.js';
import { DOCUMENT_TYPES, schemaFor, isDocumentType } from '../config/extractionSchemas.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { cleanDbJson, cleanDbString, cleanDbText } from '../utils/textSanitize.js';
import type { AiClassificationResponse, AiExtractionResponse, GeminiExecutionMeta } from '../types/index.js';

let client: GoogleGenAI | null = null;

// Gemini inlineData payloads must stay under ~20 MB of raw decoded bytes.
const MAX_INLINE_BYTES = 20 * 1024 * 1024;

const SUPPORTED_VISION_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'application/pdf',
]);

function getClient(): GoogleGenAI {
  if (!env.geminiConfigured) {
    throw new AppError(
      503,
      'Gemini API key is not configured on the server. Set GEMINI_API_KEY in backend/.env.',
      'AI_NOT_CONFIGURED',
    );
  }
  if (!client) client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  return client;
}

export function isGeminiConfigured(): boolean {
  return env.geminiConfigured;
}

export function getGeminiModel(): string {
  return env.GEMINI_MODEL;
}

export function getGeminiFallbackModel(): string | null {
  const fallback = env.GEMINI_FALLBACK_MODEL?.trim() ?? '';
  if (!fallback || fallback === env.GEMINI_MODEL.trim()) return null;
  return fallback;
}

export interface VisionAttachment {
  mimeType: string;
  dataBase64: string;
}

export interface RetryEvent {
  model: string;
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  code: string;
  httpStatus?: number;
  reason: string;
  switchedToFallback?: boolean;
}

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

const classifySchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES),
  vendor: z.string().nullable().optional(),
  documentNumber: z.string().nullable().optional(),
  confidence: z.coerce.number().min(0).max(100),
  language: z.string().default('en'),
  summary: z.string().default(''),
  reasoning: z.string().default(''),
});

const lineItemSchema = z.object({
  description: z.string().default('Item'),
  quantity: z.coerce.number().finite().nullable().optional(),
  unitPrice: z.coerce.number().finite().nullable().optional(),
  taxPercent: z.coerce.number().finite().nullable().optional(),
  taxAmount: z.coerce.number().finite().nullable().optional(),
  discount: z.coerce.number().finite().nullable().optional(),
  lineTotal: z.coerce.number().finite().nullable().optional(),
  confidence: z.coerce.number().min(0).max(100).optional(),
  page: z.coerce.number().int().min(1).optional(),
});

const extractionSchema = z.object({
  fields: z
    .array(
      z.object({
        key: z.string(),
        value: z.string().nullable().optional(),
        confidence: z.coerce.number().min(0).max(100).default(0),
        evidence: z.string().nullable().optional(),
        page: z.coerce.number().int().min(1).default(1),
      }),
    )
    .default([]),
  lineItems: z.array(lineItemSchema).default([]),
  containsHandwriting: z.boolean().default(false),
  transcribedText: z.string().nullable().optional(),
  handwritingUncertainty: z
    .array(z.object({ excerpt: z.string(), reason: z.string() }))
    .default([]),
  missingFields: z.array(z.string()).default([]),
  suspiciousValues: z
    .array(z.object({ field: z.string(), issue: z.string() }))
    .default([]),
  summary: z.string().default(''),
});

function validateAttachment(attachment?: VisionAttachment) {
  if (!attachment) return;
  const mime = attachment.mimeType.trim().toLowerCase();
  if (!SUPPORTED_VISION_MIME_TYPES.has(mime)) {
    throw new AppError(
      400,
      `Unsupported document format "${attachment.mimeType}" for AI vision processing.`,
      'UNSUPPORTED_DOCUMENT_FORMAT',
      { stage: 'gemini', mimeType: attachment.mimeType },
    );
  }
  if (!attachment.dataBase64 || attachment.dataBase64.trim().length === 0) {
    throw new AppError(
      400,
      'Document payload is empty and could not be sent to Gemini.',
      'AI_INVALID_REQUEST',
      { stage: 'gemini', mimeType: attachment.mimeType },
    );
  }
  const estimatedBytes = Math.floor((attachment.dataBase64.length * 3) / 4);
  if (estimatedBytes > MAX_INLINE_BYTES) {
    throw new AppError(
      400,
      `Document payload (${(estimatedBytes / (1024 * 1024)).toFixed(1)} MB) exceeds the inline AI processing limit of 20 MB.`,
      'AI_INVALID_REQUEST',
      { stage: 'gemini', mimeType: attachment.mimeType, estimatedBytes },
    );
  }
}

function extractHttpStatus(error: unknown): number | undefined {
  const e = error as { status?: unknown; code?: unknown; message?: unknown };
  if (typeof e?.status === 'number' && e.status >= 100 && e.status <= 599) return e.status;
  if (typeof e?.code === 'number' && e.code >= 100 && e.code <= 599) return e.code;
  const msg = typeof e?.message === 'string' ? e.message : '';
  const match = msg.match(/"code"\s*:\s*(\d{3})/);
  if (match) {
    const parsed = Number(match[1]);
    if (parsed >= 100 && parsed <= 599) return parsed;
  }
  return undefined;
}

function extractRetryDelayMs(error: unknown): number | undefined {
  const e = error as { message?: unknown; headers?: { get?: (k: string) => string | null } };
  const retryAfterHeader = e?.headers?.get?.('retry-after');
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(10_000, Math.round(seconds * 1000));
  }
  const msg = typeof e?.message === 'string' ? e.message : '';
  const jsonMatch = msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (jsonMatch) {
    return Math.min(10_000, Math.round(Number(jsonMatch[1]) * 1000));
  }
  const textMatch = msg.match(/retry in\s+(\d+(?:\.\d+)?)\s*s/i);
  if (textMatch) {
    return Math.min(10_000, Math.round(Number(textMatch[1]) * 1000));
  }
  return undefined;
}

function redactSecrets(message: string): string {
  let result = message;
  const key = env.GEMINI_API_KEY;
  if (key && key.length >= 8) {
    result = result.split(key).join('[REDACTED]');
  }
  return result.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]');
}

interface ClassifiedGeminiError {
  code: string;
  httpStatus: number;
  message: string;
  retryable: boolean;
  subcode?: string;
}

function classifyGeminiError(error: unknown, model = env.GEMINI_MODEL): ClassifiedGeminiError {
  const status = extractHttpStatus(error);
  const rawMessage = redactSecrets(error instanceof Error ? error.message : String(error ?? ''));
  const lower = rawMessage.toLowerCase();

  // Authentication / authorization — permanent, never retry or switch models.
  if (status === 401 || status === 403 || /api_key_invalid|invalid api key|api key not valid|permission.?denied/.test(lower)) {
    return {
      code: 'AI_INVALID_KEY',
      httpStatus: status ?? 401,
      message: 'Gemini authentication failed. Verify GEMINI_API_KEY in backend/.env and restart the server.',
      retryable: false,
    };
  }

  // Model unavailable / deprecated — permanent for this model, never retry.
  if (status === 404 || /no longer available|model .*not found|not_found/.test(lower)) {
    return {
      code: 'AI_MODEL_UNAVAILABLE',
      httpStatus: 502,
      message: `Configured Gemini model "${model}" is unavailable or deprecated. Update GEMINI_MODEL in backend/.env to a supported model and retry.`,
      retryable: false,
    };
  }

  // Invalid request / unsupported payload — permanent, never retry or switch models.
  if (status === 400 || /invalid_argument|unsupported mime|invalid image/.test(lower)) {
    return {
      code: 'AI_INVALID_REQUEST',
      httpStatus: 400,
      message: 'Gemini rejected the document request as invalid. Verify the file is a valid PDF or image and retry.',
      retryable: false,
    };
  }

  // Quota / rate limit — retryable, respect retryDelay guidance.
  if (status === 429 || /quota|rate.?limit|resource.?exhausted/.test(lower)) {
    return {
      code: 'AI_QUOTA_EXCEEDED',
      httpStatus: 429,
      message: 'Gemini quota or rate limit exceeded. Wait briefly and retry the processing job.',
      retryable: true,
    };
  }

  // Request timeout / upstream deadline exceeded — retryable.
  if (status === 504 || /deadline.?exceeded|timeout|timed out|aborted|aborterror/.test(lower)) {
    return {
      code: 'AI_TIMEOUT',
      httpStatus: 504,
      message: `Gemini model "${model}" timed out before completing the request (DEADLINE_EXCEEDED / aborted). Try retrying or switching to a faster supported model.`,
      retryable: true,
    };
  }

  // Upstream temporary overload / unavailability — retryable.
  if (status === 503 || /\bunavailable\b|overloaded|high demand/.test(lower)) {
    return {
      code: 'AI_SERVICE_UNAVAILABLE',
      httpStatus: 503,
      message: `Gemini model "${model}" is temporarily unavailable (high demand). Please retry shortly.`,
      retryable: true,
    };
  }

  // Network transport errors — retryable.
  if (/econnreset|econnrefused|enotfound|etimedout|fetch failed|network|socket hang up/.test(lower)) {
    return {
      code: 'AI_NETWORK_ERROR',
      httpStatus: 502,
      message: 'Network failure while reaching the Gemini API. Check internet connectivity and retry.',
      retryable: true,
    };
  }

  // Malformed JSON returned by the model — permanent for this call.
  if (error instanceof SyntaxError) {
    return {
      code: 'AI_REQUEST_FAILED',
      httpStatus: 502,
      message: 'Gemini returned malformed JSON that could not be parsed. Please retry.',
      retryable: false,
      subcode: 'MALFORMED_JSON',
    };
  }

  // Server 500/502 — retryable.
  if (status === 500 || status === 502) {
    return {
      code: 'AI_SERVICE_UNAVAILABLE',
      httpStatus: status,
      message: `Gemini API returned a temporary server error (HTTP ${status}). Please retry.`,
      retryable: true,
    };
  }

  return {
    code: 'AI_REQUEST_FAILED',
    httpStatus: 502,
    message: 'The AI service could not complete the request. Check the Gemini model, quota and network, then retry.',
    retryable: false,
  };
}

const FALLBACK_ELIGIBLE_CODES = new Set([
  'AI_SERVICE_UNAVAILABLE',
  'AI_QUOTA_EXCEEDED',
  'AI_TIMEOUT',
  'AI_NETWORK_ERROR',
]);

function isFallbackEligible(classified: ClassifiedGeminiError): boolean {
  return classified.retryable && FALLBACK_ELIGIBLE_CODES.has(classified.code);
}

function computeRetryDelayMs(attempt: number, error: unknown): number {
  const providerDelay = extractRetryDelayMs(error);
  if (providerDelay !== undefined) return providerDelay;
  const base = Math.min(4000, 400 * 2 ** (attempt - 1));
  const jitter = Math.floor(Math.random() * Math.max(50, Math.round(base * 0.25)));
  return Math.min(5000, base + jitter);
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateJson<T>(options: {
  parts: Part[];
  responseSchema: Record<string, unknown>;
  systemInstruction: string;
  onRetry?: (event: RetryEvent) => void;
}): Promise<{ data: T; meta: GeminiExecutionMeta }> {
  const ai = getClient();
  const primaryModel = getGeminiModel();
  const fallbackModel = getGeminiFallbackModel();
  const modelChain = fallbackModel ? [primaryModel, fallbackModel] : [primaryModel];
  const maxAttemptsPerModel = env.GEMINI_MAX_RETRIES + 1;

  let lastError: unknown;
  let lastClassified: ClassifiedGeminiError | null = null;
  let lastModel = primaryModel;
  let totalAttempts = 0;
  let retryDurationMs = 0;
  let fallbackUsed = false;

  for (let modelIndex = 0; modelIndex < modelChain.length; modelIndex += 1) {
    const currentModel = modelChain[modelIndex];
    const isFallback = modelIndex > 0;
    if (isFallback) fallbackUsed = true;
    lastModel = currentModel;

    let shouldTryFallback = false;

    for (let attempt = 1; attempt <= maxAttemptsPerModel; attempt += 1) {
      totalAttempts += 1;
      try {
        const response = await ai.models.generateContent({
          model: currentModel,
          contents: [{ role: 'user', parts: options.parts }],
          config: {
            systemInstruction: options.systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: options.responseSchema as never,
            temperature: 0,
            // Disable SDK-level p-retry so retries are strictly bounded in one single layer.
            httpOptions: {
              timeout: env.GEMINI_TIMEOUT_MS,
              retryOptions: { attempts: 1 },
            },
          },
        });
        const text = response.text;
        if (!text || !text.trim()) {
          throw new AppError(
            502,
            'Gemini returned an empty response. Please retry.',
            'AI_REQUEST_FAILED',
            {
              stage: 'gemini',
              primaryModel,
              fallbackModel,
              model: currentModel,
              modelUsed: currentModel,
              fallbackUsed,
              httpStatus: 502,
              errorCategory: 'AI_REQUEST_FAILED',
              subcode: 'EMPTY_RESPONSE',
              attempts: totalAttempts,
              retryDurationMs,
              finalOutcome: 'failed',
            },
          );
        }
        let data: T;
        try {
          data = JSON.parse(text) as T;
        } catch {
          // Some responses wrap JSON in markdown fences; strip them before failing.
          const stripped = text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
          data = JSON.parse(stripped) as T;
        }
        return {
          data,
          meta: {
            primaryModel,
            fallbackModel,
            modelUsed: currentModel,
            fallbackUsed: isFallback,
            attempts: totalAttempts,
            retryDurationMs,
            finalOutcome: isFallback ? 'fallback_success' : 'success',
            responseStatus: 200,
            extractionMethod: 'ai',
            ...(lastClassified
              ? {
                  recoveredFromErrorCode: lastClassified.code,
                  recoveredFromHttpStatus: lastClassified.httpStatus,
                }
              : {}),
          },
        };
      } catch (error) {
        lastError = error;
        if (error instanceof AppError) {
          logger.warn('Gemini request failed', {
            attempt,
            maxAttempts: maxAttemptsPerModel,
            model: currentModel,
            code: error.code,
            httpStatus: error.status,
            retryable: false,
            message: redactSecrets(error.message),
          });
          throw error;
        }
        const classified = classifyGeminiError(error, currentModel);
        lastClassified = classified;
        const safeMessage = redactSecrets(error instanceof Error ? error.message : String(error));
        logger.warn('Gemini request failed', {
          attempt,
          maxAttempts: maxAttemptsPerModel,
          model: currentModel,
          code: classified.code,
          httpStatus: classified.httpStatus,
          retryable: classified.retryable,
          message: safeMessage,
        });
        // Never retry or switch models on permanent errors (invalid key, 400, 404, malformed JSON).
        if (!classified.retryable) {
          shouldTryFallback = false;
          break;
        }
        if (attempt < maxAttemptsPerModel) {
          const delayMs = computeRetryDelayMs(attempt, error);
          retryDurationMs += delayMs;
          options.onRetry?.({
            model: currentModel,
            attempt,
            maxAttempts: maxAttemptsPerModel,
            delayMs,
            code: classified.code,
            httpStatus: classified.httpStatus,
            reason: classified.message,
          });
          await sleep(delayMs);
        } else if (!isFallback && modelIndex + 1 < modelChain.length && isFallbackEligible(classified)) {
          shouldTryFallback = true;
          options.onRetry?.({
            model: modelChain[modelIndex + 1],
            attempt: totalAttempts,
            maxAttempts: maxAttemptsPerModel * modelChain.length,
            delayMs: 0,
            code: classified.code,
            httpStatus: classified.httpStatus,
            reason: `Switching from ${currentModel} to fallback model ${modelChain[modelIndex + 1]} after temporary ${classified.code} failure.`,
            switchedToFallback: true,
          });
        }
      }
    }

    if (!shouldTryFallback) break;
  }

  if (lastError instanceof AppError) throw lastError;
  const info = lastClassified ?? classifyGeminiError(lastError, lastModel);
  const message =
    fallbackUsed && fallbackModel
      ? `Both primary model "${primaryModel}" and fallback model "${fallbackModel}" failed (${info.code}). ${info.message}`
      : info.message;
  throw new AppError(
    info.httpStatus,
    message,
    info.code,
    {
      stage: 'gemini',
      primaryModel,
      fallbackModel,
      model: lastModel,
      modelUsed: lastModel,
      fallbackUsed,
      httpStatus: info.httpStatus,
      errorCategory: info.code,
      attempts: totalAttempts,
      retryDurationMs,
      finalOutcome: 'failed',
      ...(info.subcode ? { subcode: info.subcode } : {}),
    },
    { cause: lastError },
  );
}

const CLASSIFY_SYSTEM = `You classify business, educational, and personal documents for a document intelligence platform.
Inspect the ACTUAL document content carefully (including handwritten English text in attached photos/scans — never rely solely on OCR text or filename).
Choose exactly one documentType from:
- Invoice: bills, tax invoices, commercial invoices, credit notes, payment requests (look for Invoice Number, Bill To, Ship To, Subtotal, Tax/GST/VAT, Total Due, Due Date, Payment Terms, Vendor Info). Do NOT classify as Invoice merely because an amount appears.
- Receipt: payment receipts, sales receipts, proof of payment showing Amount Paid, Receipt Number, Payment Method, thank you for payment.
- Certificate: certificates of completion/achievement/compliance/incorporation/registration/insurance, bonafide/student/school/conduct certificates (look for Certificate title, Issuing Organization, Recipient/Holder Name, Date of Issue, Qualification/Course, Authorized Signature). Do NOT classify as Certificate merely because a person's name appears.
- Identity Document: passports, driver licenses, national ID cards, Aadhaar, PAN, containing DOB, nationality, ID number, issuing authority.
- Contract: agreements, MSAs, NDAs, leases, employment contracts containing clauses like governing law, termination, confidentiality, effective date, parties.
- Purchase Order: purchase orders requesting goods/services with PO Number, order/delivery date, buyer, vendor, line items.
- Bank Statement: bank/account statements with account number, statement period, opening/closing balance, debits/credits.
- Resume / CV: resumes or CVs with work experience, education, skills, projects.
- Form: structured application, onboarding, registration, mandate, declaration forms, and handwritten permission/on-duty (OD)/leave request letters.
- Report: analytical statements, audits, financial/status/performance reports with executive summary, findings, reporting period.
- Other: handwritten notes, memos, letters, or documents that genuinely do not fit any category above.

Extract the vendor or issuing organisation, the document number (invoice/certificate/PO/ID/reference number), a one sentence summary, and concise reasoning citing the specific indicators observed in the document content.
If a value is not clearly present in the document, return null. Never invent information.
Confidence MUST be a percentage number between 0 and 100 (for example 95 for very confident, NOT 0.95).`;

export async function classifyDocument(input: {
  text: string;
  attachment?: VisionAttachment;
  onRetry?: (event: RetryEvent) => void;
}): Promise<AiClassificationResponse> {
  validateAttachment(input.attachment);
  const parts: Part[] = [];
  if (input.text.trim().length > 0) {
    parts.push({ text: `DOCUMENT TEXT:\n${input.text.slice(0, 30_000)}` });
  }
  if (input.attachment) {
    parts.push({
      inlineData: { mimeType: input.attachment.mimeType, data: input.attachment.dataBase64 },
    });
  }
  if (parts.length === 0) parts.push({ text: 'No readable content was provided.' });

  const { data: raw, meta } = await generateJson<unknown>({
    parts,
    systemInstruction: CLASSIFY_SYSTEM,
    onRetry: input.onRetry,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        documentType: {
          type: Type.STRING,
          enum: [...DOCUMENT_TYPES],
        },
        vendor: { type: Type.STRING, nullable: true },
        documentNumber: { type: Type.STRING, nullable: true },
        confidence: { type: Type.NUMBER, description: 'Percentage confidence from 0 to 100 (e.g. 95, not 0.95).' },
        language: { type: Type.STRING },
        summary: { type: Type.STRING },
        reasoning: { type: Type.STRING },
      },
      required: ['documentType', 'confidence', 'summary'],
      propertyOrdering: ['documentType', 'vendor', 'documentNumber', 'confidence', 'language', 'summary', 'reasoning'],
    },
  });

  let parsed;
  try {
    parsed = classifySchema.parse(raw);
  } catch (error) {
    throw new AppError(
      502,
      'Gemini returned a classification response that did not match the expected schema.',
      'AI_REQUEST_FAILED',
      {
        stage: 'gemini',
        primaryModel: meta.primaryModel,
        fallbackModel: meta.fallbackModel,
        model: meta.modelUsed,
        modelUsed: meta.modelUsed,
        fallbackUsed: meta.fallbackUsed,
        attempts: meta.attempts,
        retryDurationMs: meta.retryDurationMs,
        errorCategory: 'AI_REQUEST_FAILED',
        subcode: 'SCHEMA_MISMATCH',
        finalOutcome: 'failed',
      },
      { cause: error },
    );
  }
  return {
    documentType: isDocumentType(parsed.documentType) ? parsed.documentType : 'Other',
    vendor: cleanDbText(parsed.vendor)?.trim() || null,
    documentNumber: cleanDbText(parsed.documentNumber)?.trim() || null,
    confidence: Math.round(parsed.confidence * 10) / 10,
    language: cleanDbString(parsed.language || 'en'),
    summary: cleanDbString(parsed.summary).slice(0, 2000),
    reasoning: cleanDbString(parsed.reasoning ?? '').slice(0, 1000),
    meta,
  };
}

const EXTRACTION_SYSTEM = `You are a precise document data extraction and handwriting recognition engine.
Extract ONLY the requested fields from the document. Follow these strict rules:
1. Never invent, guess, calculate or complete missing values. If a field is not present in the document, return value: null and include its key in missingFields.
2. Copy values as written in the document. Keep currency symbols, commas and date formats as shown.
3. evidence must be a short verbatim quote from the document that supports the value (or null if the value is null).
4. confidence is a percentage number from 0 to 100 (e.g. 95, NOT 0.95) reflecting how certain the value is read from the document.
5. Report inconsistent, contradictory or suspicious values in suspiciousValues with the field key and a short issue description.
6. page is the 1-based page number where the value appears (use 1 if unknown).
7. For photographs or scanned images containing handwritten or mixed printed + handwritten English text:
   - Read the attached image directly instead of relying solely on any provided OCR text layer.
   - Set containsHandwriting to true when any meaningful text is handwritten.
   - Transcribe the readable text faithfully into transcribedText, preserving line breaks, paragraph structure, original wording, spelling, names, dates, addresses, registration/ID numbers, subject/title, and main content.
   - Ignore decorative marks, borders, signatures, and stray strokes (do NOT turn them into random characters or symbols).
   - Mark any illegible or unclear handwritten word explicitly as [Unclear] — NEVER invent or guess missing words.
   - Record each uncertain or unreadable handwritten span in handwritingUncertainty with its excerpt and reason.
   - Lower field confidence honestly when handwriting is ambiguous or partially illegible.`;

const HANDWRITING_TRANSCRIBE_SYSTEM = `You are an expert English handwriting recognition and document transcription engine.
Read the attached image or scanned document directly and transcribe its actual written content faithfully.

Strict rules:
1. Recognize handwritten English words, numbers, dates, names, addresses, registration/ID numbers, subjects, headings, and full paragraphs.
2. Support mixed printed and handwritten content — keep both accurately separated with original line breaks and paragraph structure.
3. Preserve the original wording and spelling as accurately as possible. Do NOT summarize, paraphrase, or invent missing words.
4. Ignore decorative marks, borders, lines, checkboxes, stamps without legible text, signatures, and stray pen strokes. Never emit meaningless symbol strings like "&/ § i § & b".
5. Whenever a word or phrase genuinely cannot be read reliably, write [Unclear] in its place and add an entry to handwritingUncertainty with the excerpt and concise reason.
6. Set containsHandwriting to true if any meaningful portion of the document is handwritten.
7. If the entire image is blank or completely illegible, return transcribedText: null and explain why in handwritingUncertainty.`;

const transcribeSchema = z.object({
  containsHandwriting: z.boolean().default(false),
  transcribedText: z.string().nullable().optional(),
  handwritingUncertainty: z
    .array(z.object({ excerpt: z.string(), reason: z.string() }))
    .default([]),
});

export interface HandwritingTranscriptionResult {
  containsHandwriting: boolean;
  transcribedText: string | null;
  handwritingUncertainty: Array<{ excerpt: string; reason: string }>;
  meta?: GeminiExecutionMeta;
}

/**
 * Dedicated Gemini Vision handwriting recognition pass.
 * Sends ONLY the image bytes (never noisy Tesseract OCR text) so printed-text OCR
 * errors cannot bias or pollute handwriting recognition.
 */
export async function transcribeDocumentImage(input: {
  attachment: VisionAttachment;
  onRetry?: (event: RetryEvent) => void;
}): Promise<HandwritingTranscriptionResult> {
  validateAttachment(input.attachment);
  const { data: raw, meta } = await generateJson<unknown>({
    parts: [
      {
        text: 'Transcribe all readable printed and handwritten English text from this document image verbatim. Preserve paragraphs and line breaks. Mark illegible words as [Unclear]. Ignore signatures and stray marks.',
      },
      {
        inlineData: { mimeType: input.attachment.mimeType, data: input.attachment.dataBase64 },
      },
    ],
    systemInstruction: HANDWRITING_TRANSCRIBE_SYSTEM,
    onRetry: input.onRetry,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        containsHandwriting: { type: Type.BOOLEAN },
        transcribedText: { type: Type.STRING, nullable: true },
        handwritingUncertainty: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              excerpt: { type: Type.STRING },
              reason: { type: Type.STRING },
            },
            required: ['excerpt', 'reason'],
            propertyOrdering: ['excerpt', 'reason'],
          },
        },
      },
      required: ['containsHandwriting', 'transcribedText', 'handwritingUncertainty'],
      propertyOrdering: ['containsHandwriting', 'transcribedText', 'handwritingUncertainty'],
    },
  });

  const parsed = transcribeSchema.parse(raw);
  return {
    containsHandwriting: Boolean(parsed.containsHandwriting),
    transcribedText: parsed.transcribedText
      ? cleanDbString(parsed.transcribedText).trim().slice(0, 40_000) || null
      : null,
    handwritingUncertainty: (parsed.handwritingUncertainty ?? [])
      .filter((item) => item.excerpt?.trim() || item.reason?.trim())
      .map((item) => ({
        excerpt: cleanDbString(item.excerpt || '[Unclear]').slice(0, 240),
        reason: cleanDbString(item.reason || 'Handwriting could not be read reliably.').slice(0, 300),
      })),
    meta,
  };
}

export async function extractDocument(input: {
  documentType: string;
  text: string;
  attachment?: VisionAttachment;
  extraInstruction?: string;
  onRetry?: (event: RetryEvent) => void;
}): Promise<AiExtractionResponse> {
  validateAttachment(input.attachment);
  const defs = schemaFor(input.documentType);
  const properties: Record<string, unknown> = {
    key: { type: Type.STRING },
    value: { type: Type.STRING, nullable: true },
    confidence: { type: Type.NUMBER, description: 'Percentage confidence from 0 to 100 (e.g. 95, not 0.95).' },
    evidence: { type: Type.STRING, nullable: true },
    page: { type: Type.INTEGER },
  };

  const fieldList = defs
    .map(
      (def) =>
        `- ${def.key} (${def.label}, group: ${def.group}, expected type: ${def.type}${def.required ? ', required' : ''}): ${def.description}`,
    )
    .join('\n');

  const parts: Part[] = [
    {
      text: `DOCUMENT TYPE: ${input.documentType}\n\nFIELDS TO EXTRACT (use these exact keys):\n${fieldList}\n\nDOCUMENT TEXT:\n${
        input.text.trim().length > 0 ? input.text.slice(0, 40_000) : '(no text layer; read the attached document image or PDF directly)'
      }`,
    },
  ];
  if (input.extraInstruction) parts.push({ text: input.extraInstruction });
  if (input.attachment) {
    parts.push({
      inlineData: { mimeType: input.attachment.mimeType, data: input.attachment.dataBase64 },
    });
  }

  const allowedKeys = new Set(defs.map((def) => def.key));
  const todayIso = new Date().toISOString().slice(0, 10);
  const isInvoice = input.documentType === 'Invoice';
  const invoiceInstruction = isInvoice
    ? '\n7. For Invoice documents, also extract every line item row into lineItems (description, quantity, unitPrice, taxPercent, taxAmount, discount, lineTotal, confidence, page) as printed. Do not invent missing numbers or calculate values.'
    : '';
  const { data: raw, meta } = await generateJson<unknown>({
    parts,
    systemInstruction: `${EXTRACTION_SYSTEM}${invoiceInstruction}\n\nToday's date (UTC) is ${todayIso}. Use this date when evaluating whether a date is in the past or future.`,
    onRetry: input.onRetry,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        fields: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties,
            required: ['key', 'value', 'confidence'],
            propertyOrdering: ['key', 'value', 'confidence', 'evidence', 'page'],
          },
        },
        ...(isInvoice
          ? {
              lineItems: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    description: { type: Type.STRING },
                    quantity: { type: Type.NUMBER, nullable: true },
                    unitPrice: { type: Type.NUMBER, nullable: true },
                    taxPercent: { type: Type.NUMBER, nullable: true },
                    taxAmount: { type: Type.NUMBER, nullable: true },
                    discount: { type: Type.NUMBER, nullable: true },
                    lineTotal: { type: Type.NUMBER, nullable: true },
                    confidence: { type: Type.NUMBER },
                    page: { type: Type.INTEGER },
                  },
                  required: ['description'],
                },
              },
            }
          : {}),
        containsHandwriting: { type: Type.BOOLEAN },
        transcribedText: { type: Type.STRING, nullable: true },
        handwritingUncertainty: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              excerpt: { type: Type.STRING },
              reason: { type: Type.STRING },
            },
            required: ['excerpt', 'reason'],
            propertyOrdering: ['excerpt', 'reason'],
          },
        },
        missingFields: { type: Type.ARRAY, items: { type: Type.STRING } },
        suspiciousValues: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              field: { type: Type.STRING },
              issue: { type: Type.STRING },
            },
            required: ['field', 'issue'],
            propertyOrdering: ['field', 'issue'],
          },
        },
        summary: { type: Type.STRING },
      },
      required: ['fields', 'missingFields', 'suspiciousValues', 'summary'],
      propertyOrdering: [
        'fields',
        ...(isInvoice ? ['lineItems'] : []),
        'containsHandwriting',
        'transcribedText',
        'handwritingUncertainty',
        'missingFields',
        'suspiciousValues',
        'summary',
      ],
    },
  });

  let parsed;
  try {
    parsed = extractionSchema.parse(raw);
  } catch (error) {
    throw new AppError(
      502,
      'Gemini returned an extraction response that did not match the expected schema.',
      'AI_REQUEST_FAILED',
      {
        stage: 'gemini',
        primaryModel: meta.primaryModel,
        fallbackModel: meta.fallbackModel,
        model: meta.modelUsed,
        modelUsed: meta.modelUsed,
        fallbackUsed: meta.fallbackUsed,
        attempts: meta.attempts,
        retryDurationMs: meta.retryDurationMs,
        errorCategory: 'AI_REQUEST_FAILED',
        subcode: 'SCHEMA_MISMATCH',
        finalOutcome: 'failed',
      },
      { cause: error },
    );
  }
  const byKey = new Map<string, AiExtractionResponse['fields'][number]>();
  for (const field of parsed.fields) {
    if (!allowedKeys.has(field.key)) continue;
    const rawValue = field.value === null || field.value === undefined ? null : cleanDbString(String(field.value)).trim();
    byKey.set(field.key, {
      key: field.key,
      value: rawValue === '' ? null : rawValue,
      confidence: Math.round(Math.min(100, Math.max(0, field.confidence)) * 10) / 10,
      evidence: cleanDbText(field.evidence)?.trim() || null,
      page: field.page || 1,
    });
  }

  const fields = defs.map((def) => {
    const found = byKey.get(def.key);
    if (found) return found;
    return { key: def.key, value: null, confidence: 0, evidence: null, page: 1 };
  });

  const missingFields = Array.from(
    new Set([
      ...parsed.missingFields.filter((key) => allowedKeys.has(key)),
      ...fields.filter((field) => field.value === null).map((field) => field.key),
    ]),
  );

  const lineItems = (parsed.lineItems ?? []).map((item) => ({
    description: cleanDbString(item.description || 'Item').slice(0, 300),
    quantity: item.quantity ?? null,
    unitPrice: item.unitPrice ?? null,
    taxPercent: item.taxPercent ?? null,
    taxAmount: item.taxAmount ?? null,
    discount: item.discount ?? null,
    lineTotal: item.lineTotal ?? null,
    confidence: item.confidence !== undefined ? Math.round(Math.min(100, Math.max(0, item.confidence)) * 10) / 10 : undefined,
    page: item.page ?? 1,
  }));

  const transcribedText = parsed.transcribedText
    ? cleanDbString(parsed.transcribedText).trim().slice(0, 40_000) || null
    : null;
  const handwritingUncertainty = (parsed.handwritingUncertainty ?? [])
    .filter((item) => item.excerpt?.trim() || item.reason?.trim())
    .map((item) => ({
      excerpt: cleanDbString(item.excerpt || '[unreadable]').slice(0, 240),
      reason: cleanDbString(item.reason || 'Handwriting could not be read reliably.').slice(0, 300),
    }));

  return {
    fields,
    lineItems,
    containsHandwriting: Boolean(parsed.containsHandwriting),
    transcribedText,
    handwritingUncertainty,
    missingFields,
    suspiciousValues: parsed.suspiciousValues
      .filter((item) => allowedKeys.has(item.field))
      .map((item) => ({ field: item.field, issue: cleanDbString(item.issue).slice(0, 500) })),
    summary: cleanDbString(parsed.summary).slice(0, 2000),
    rawOutput: cleanDbJson(parsed),
    meta,
  };
}
