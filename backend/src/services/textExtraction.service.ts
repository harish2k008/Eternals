import { createRequire } from 'node:module';
import mammoth from 'mammoth';
import { createWorker } from 'tesseract.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import {
  emptySanitizeStats,
  mergeSanitizeStats,
  sanitizePgText,
  type SanitizeStats,
} from '../utils/textSanitize.js';

const require = createRequire(import.meta.url);

export interface PageExtractionResult {
  pageNumber: number;
  charCount: number;
  sanitizedRemoved: number;
  error?: string;
}

export interface TextExtractionResult {
  text: string;
  pages: number;
  method: 'pdf-text' | 'docx' | 'ocr' | 'vision-only';
  usedOcr: boolean;
  pageResults: PageExtractionResult[];
  sanitization: SanitizeStats;
}

interface PdfTextItem {
  str: string;
  transform?: number[];
}

interface PdfPageData {
  pageIndex?: number;
  getTextContent: (options?: {
    normalizeWhitespace?: boolean;
    disableCombineTextItems?: boolean;
  }) => Promise<{ items: PdfTextItem[] }>;
}

async function extractPdf(buffer: Buffer): Promise<TextExtractionResult> {
  if (buffer.length === 0) {
    throw new AppError(422, 'Unable to parse PDF document: file is empty.', 'PDF_PARSE_FAILED', {
      stage: 'pdf-parse',
    });
  }
  const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (
    data: Uint8Array,
    options?: { pagerender?: (pageData: PdfPageData) => Promise<string> },
  ) => Promise<{
    text: string;
    numpages: number;
  }>;

  const pageResults: PageExtractionResult[] = [];
  let totalSanitization = emptySanitizeStats();
  let pageSequence = 0;

  const renderPage = async (pageData: PdfPageData): Promise<string> => {
    pageSequence += 1;
    const pageNumber = typeof pageData.pageIndex === 'number' ? pageData.pageIndex + 1 : pageSequence;
    try {
      const content = await pageData.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      });
      let lastY: number | undefined;
      let rawPageText = '';
      for (const item of content.items) {
        const y = item.transform?.[5];
        if (lastY === y || lastY === undefined) {
          rawPageText += item.str;
        } else {
          rawPageText += `\n${item.str}`;
        }
        lastY = y;
      }
      // PDF font/ToUnicode CMaps (especially CID/Identity-H fonts in pdf.js v1.10.100) can
      // emit U+0000 null bytes or lone surrogates, which PostgreSQL rejects with SQLSTATE 22021.
      // Sanitize immediately at the extraction source and record counts (never raw text).
      const { text: cleanPageText, stats } = sanitizePgText(rawPageText);
      totalSanitization = mergeSanitizeStats(totalSanitization, stats);
      const trimmed = cleanPageText.trim();
      pageResults.push({
        pageNumber,
        charCount: trimmed.length,
        sanitizedRemoved: stats.totalRemoved,
      });
      if (stats.totalRemoved > 0) {
        logger.warn('Sanitized invalid characters from extracted PDF page text', {
          pageNumber,
          nullBytesRemoved: stats.nullBytesRemoved,
          loneSurrogatesRemoved: stats.loneSurrogatesRemoved,
          controlCharsRemoved: stats.controlCharsRemoved,
        });
      }
      return cleanPageText;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      pageResults.push({
        pageNumber,
        charCount: 0,
        sanitizedRemoved: 0,
        error: detail.slice(0, 300),
      });
      logger.warn('Failed to extract text from PDF page', { pageNumber, message: detail });
      return '';
    }
  };

  // pdf-parse@1.1.1 bundles pdf.js v1.10.100, whose Stream.makeSubStream drops byteOffset
  // on this.bytes.buffer. Passing a Node Buffer lets LoopbackPort clone it via new Buffer(),
  // which allocates small PDFs from Node's shared 8 KB slab pool at a non-zero byteOffset and
  // causes pdf.js to read unrelated memory ("Command token too long: 128", "bad XRef entry").
  // Copying into a plain Uint8Array guarantees a dedicated ArrayBuffer with byteOffset === 0.
  const bytes = new Uint8Array(buffer);
  let result: { text: string; numpages: number };
  try {
    result = await pdfParse(bytes, { pagerender: renderPage });
  } catch (error) {
    const detail = sanitizePgText(error instanceof Error ? error.message : String(error)).text;
    throw new AppError(
      422,
      `Unable to parse PDF document: ${detail}`,
      'PDF_PARSE_FAILED',
      { stage: 'pdf-parse', originalError: detail },
      { cause: error },
    );
  }

  const pageErrors = pageResults.filter((p) => Boolean(p.error));
  if (pageResults.length > 0 && pageErrors.length === pageResults.length) {
    throw new AppError(
      422,
      `Unable to extract text from any page of this PDF (${pageErrors[0].error ?? 'page render error'}).`,
      'PDF_PARSE_FAILED',
      { stage: 'pdf-parse', pageErrors: pageErrors.length, pages: pageResults.length },
    );
  }

  const finalSanitized = sanitizePgText(result.text ?? '');
  totalSanitization = mergeSanitizeStats(totalSanitization, finalSanitized.stats);
  const text = finalSanitized.text.trim();
  const pages = Math.max(1, result.numpages || pageResults.length || 1);

  return {
    text,
    pages,
    method: text.length >= 40 ? 'pdf-text' : 'vision-only',
    usedOcr: false,
    pageResults: pageResults.sort((a, b) => a.pageNumber - b.pageNumber),
    sanitization: totalSanitization,
  };
}

async function extractDocx(buffer: Buffer): Promise<TextExtractionResult> {
  if (buffer.length === 0) {
    throw new AppError(422, 'Unable to parse DOCX document: file is empty.', 'DOCX_PARSE_FAILED', {
      stage: 'docx-parse',
    });
  }
  try {
    const result = await mammoth.extractRawText({ buffer });
    const sanitized = sanitizePgText(result.value ?? '');
    const text = sanitized.text.trim();
    if (sanitized.stats.totalRemoved > 0) {
      logger.warn('Sanitized invalid characters from extracted DOCX text', {
        nullBytesRemoved: sanitized.stats.nullBytesRemoved,
        loneSurrogatesRemoved: sanitized.stats.loneSurrogatesRemoved,
        controlCharsRemoved: sanitized.stats.controlCharsRemoved,
      });
    }
    return {
      text,
      pages: 1,
      method: 'docx',
      usedOcr: false,
      pageResults: [
        {
          pageNumber: 1,
          charCount: text.length,
          sanitizedRemoved: sanitized.stats.totalRemoved,
        },
      ],
      sanitization: sanitized.stats,
    };
  } catch (error) {
    const detail = sanitizePgText(error instanceof Error ? error.message : String(error)).text;
    throw new AppError(
      422,
      `Unable to parse DOCX document: ${detail}`,
      'DOCX_PARSE_FAILED',
      { stage: 'docx-parse', originalError: detail },
      { cause: error },
    );
  }
}

async function extractImageOcr(buffer: Buffer): Promise<TextExtractionResult> {
  if (buffer.length === 0) {
    throw new AppError(422, 'Unable to read image: file is empty.', 'IMAGE_PARSE_FAILED', {
      stage: 'ocr',
    });
  }
  let workerError: unknown = null;
  try {
    // Pass errorHandler so tesseract.js does not throw an uncaught exception from its
    // MessagePort callback when given a corrupted image (it already rejects the promise).
    const worker = await createWorker('eng', 1, {
      errorHandler: (err) => {
        workerError = err;
      },
    });
    try {
      const { data } = await worker.recognize(buffer);
      const sanitized = sanitizePgText(data.text ?? '');
      const text = sanitized.text.trim();
      if (sanitized.stats.totalRemoved > 0) {
        logger.warn('Sanitized invalid characters from OCR output', {
          nullBytesRemoved: sanitized.stats.nullBytesRemoved,
          loneSurrogatesRemoved: sanitized.stats.loneSurrogatesRemoved,
          controlCharsRemoved: sanitized.stats.controlCharsRemoved,
        });
      }
      return {
        text,
        pages: 1,
        method: 'ocr',
        usedOcr: true,
        pageResults: [
          {
            pageNumber: 1,
            charCount: text.length,
            sanitizedRemoved: sanitized.stats.totalRemoved,
          },
        ],
        sanitization: sanitized.stats,
      };
    } finally {
      await worker.terminate();
    }
  } catch (error) {
    // OCR is best-effort for valid images: Gemini vision can still read the raw image bytes.
    const cause = error ?? workerError;
    const detail = sanitizePgText(cause instanceof Error ? cause.message : String(cause)).text;
    logger.warn('OCR failed; falling back to AI vision only', { message: detail });
    return {
      text: '',
      pages: 1,
      method: 'vision-only',
      usedOcr: false,
      pageResults: [
        {
          pageNumber: 1,
          charCount: 0,
          sanitizedRemoved: 0,
          error: detail.slice(0, 300),
        },
      ],
      sanitization: emptySanitizeStats(),
    };
  }
}

/** Extract a PostgreSQL-safe UTF-8 text layer from an uploaded file. Scanned PDFs and images fall back to AI vision. */
export async function extractDocumentText(input: {
  buffer: Buffer;
  mimeType: string;
}): Promise<TextExtractionResult> {
  const { buffer, mimeType } = input;
  if (mimeType === 'application/pdf') {
    return extractPdf(buffer);
  }
  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return extractDocx(buffer);
  }
  if (mimeType.startsWith('image/')) {
    return extractImageOcr(buffer);
  }
  return {
    text: '',
    pages: 1,
    method: 'vision-only',
    usedOcr: false,
    pageResults: [],
    sanitization: emptySanitizeStats(),
  };
}
