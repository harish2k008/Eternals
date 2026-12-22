/**
 * Document-type-aware sensitive identifier masking.
 *
 * Original uploaded files and stored DB values are never mutated by these helpers.
 * Apply masking at API serialization, notification, export, and logging boundaries so
 * full Aadhaar, PAN, Passport, Bank Account, and other government ID numbers are never
 * exposed unnecessarily while ordinary business numbers (invoice numbers, GSTINs, totals,
 * dates, phone numbers, PO/certificate IDs) remain untouched.
 */

export interface MaskContext {
  documentType?: string | null;
  documentName?: string | null;
  idType?: string | null;
  isIdentityContext?: boolean;
}

const IDENTITY_DOC_KEYWORDS =
  /\b(aadhaar|aadhar|adhaar|uidai|pan\s*card|permanent\s*account|passport|voter\s*id|epic\s*no|driving\s*licen[cs]e|driver'?s?\s*licen[cs]e|national\s*id|government\s*id|ssn|social\s*security)\b/i;

const BANK_DOC_KEYWORDS =
  /\b(bank\s*statement|account\s*statement|savings\s*account|current\s*account|ifsc|account\s*number)\b/i;

const SENSITIVE_FIELD_KEYS = new Set([
  'account_number',
]);

const IDENTITY_NUMBER_FIELD_KEYS = new Set([
  'document_number',
]);

const SECRET_LOG_KEYS = new Set([
  'password',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'authorization',
  'token',
  'jwt',
  'jwt_secret',
  'gemini_api_key',
  'apikey',
  'api_key',
  'database_url',
  'secret',
]);

/** Replace all but the last `visibleCount` alphanumeric characters with '*', preserving separators. */
function maskPreservingSeparators(raw: string, visibleCount = 4): string {
  const value = raw.trim();
  if (!value) return value;

  const chars = Array.from(value);
  const alnumIndices: number[] = [];
  for (let i = 0; i < chars.length; i += 1) {
    if (/[A-Za-z0-9]/.test(chars[i])) alnumIndices.push(i);
  }
  if (alnumIndices.length === 0) return value;
  if (alnumIndices.length <= visibleCount) {
    for (const idx of alnumIndices) chars[idx] = '*';
    return chars.join('');
  }
  const cutoff = alnumIndices.length - visibleCount;
  for (let i = 0; i < cutoff; i += 1) {
    chars[alnumIndices[i]] = '*';
  }
  return chars.join('');
}

/** True if the value is already masked (contains 4+ '*' or 'X' mask chars). */
export function isAlreadyMasked(value: string | null | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return /[*•]{4,}/.test(trimmed) || /^[Xx]{4,}[\s-]/.test(trimmed) || /^[Xx]{4,}\d{3,4}$/.test(trimmed);
}

/** Mask an Aadhaar number showing only the last 4 digits (e.g. "1234 5678 9012" -> "**** **** 9012"). */
export function maskAadhaar(value: string): string {
  const trimmed = value.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length !== 12) return maskPreservingSeparators(trimmed, 4);
  const last4 = digits.slice(-4);
  if (trimmed.includes('-') && !trimmed.includes(' ')) {
    return `****-****-${last4}`;
  }
  return `**** **** ${last4}`;
}

/** Mask a PAN number showing only the last 4 characters (e.g. "ABCDE1234F" -> "******234F"). */
export function maskPan(value: string): string {
  const trimmed = value.trim().toUpperCase();
  if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(trimmed)) return maskPreservingSeparators(trimmed, 4);
  return `******${trimmed.slice(-4)}`;
}

/** Mask a Passport number showing only the last 4 characters (e.g. "K1234567" -> "****4567"). */
export function maskPassport(value: string): string {
  return maskPreservingSeparators(value.trim(), 4);
}

/** Mask a bank account number showing only the last 4 characters. */
export function maskAccountNumber(value: string): string {
  const trimmed = value.trim();
  if (isAlreadyMasked(trimmed)) return trimmed;
  return maskPreservingSeparators(trimmed, 4);
}

/** True when document metadata indicates an identity or sensitive government ID document. */
export function isIdentityDocumentContext(ctx?: MaskContext): boolean {
  if (!ctx) return false;
  if (ctx.isIdentityContext) return true;
  if (ctx.documentType === 'Identity Document') return true;
  if (ctx.idType && IDENTITY_DOC_KEYWORDS.test(ctx.idType)) return true;
  if (ctx.documentName && IDENTITY_DOC_KEYWORDS.test(ctx.documentName)) return true;
  return false;
}

/** True when a field key is a sensitive identifier that must always be masked. */
export function isSensitiveIdentifierField(
  fieldKey: string,
  documentType?: string | null,
  ctx?: MaskContext,
): boolean {
  if (SENSITIVE_FIELD_KEYS.has(fieldKey)) return true;
  if (IDENTITY_NUMBER_FIELD_KEYS.has(fieldKey) && isIdentityDocumentContext({ ...ctx, documentType })) {
    return true;
  }
  return false;
}

/** Check whether a value looks like an explicit Aadhaar, PAN, SSN, or masked-worthy ID. */
function looksLikeAadhaar(value: string): boolean {
  const trimmed = value.trim();
  return /^(?:\d{4}[\s-]\d{4}[\s-]\d{4}|\d{12})$/.test(trimmed);
}

function looksLikePan(value: string): boolean {
  return /^[A-Z]{5}\d{4}[A-Z]$/i.test(value.trim());
}

function looksLikeSsn(value: string): boolean {
  return /^\d{3}-\d{2}-\d{4}$/.test(value.trim());
}

function looksLikeBankAccountInContext(value: string, documentType?: string | null): boolean {
  if (documentType !== 'Bank Statement') return false;
  const digits = value.replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 20;
}

/**
 * Mask sensitive identifiers inside arbitrary free text (summaries, OCR text, evidence,
 * notes, notifications, logs, error messages, export cells).
 * Uses strict boundary guards so GSTINs, invoice numbers, amounts, dates, UUIDs, and
 * 10-digit phone numbers are never mistakenly masked.
 */
export function maskSensitiveText(text: string, ctx?: MaskContext): string {
  if (!text) return text;
  const identityCtx = isIdentityDocumentContext(ctx) || IDENTITY_DOC_KEYWORDS.test(text);
  const bankCtx = ctx?.documentType === 'Bank Statement' || BANK_DOC_KEYWORDS.test(text);
  let out = text;

  // 1. Keyword-anchored Aadhaar (12 digits with optional spaces/hyphens, even starting with 0/1)
  out = out.replace(
    /(\b(?:aadhaar|aadhar|adhaar|uidai|uid)(?:\s*(?:no|num|number|id|#))?[\s:.-]{0,6})(\d{4}[\s-]?\d{4}[\s-]?\d{4})(?![\d-])/gi,
    (_m, prefix: string, num: string) => `${prefix}${maskAadhaar(num)}`,
  );

  // 2. Standalone 4-4-4 Aadhaar format (e.g. "1234 5678 9012" or "1234-5678-9012")
  //    Negative guards skip 16-digit card numbers and UUID segments.
  out = out.replace(
    /(?<![A-Za-z0-9-])(\d{4})([\s-]+)(\d{4})([\s-]+)(\d{4})(?![A-Za-z0-9-])(?!\s+\d{4}\b)/g,
    (match, _a: string, sep1: string, _b: string, sep2: string, last4: string) => {
      if (sep1.includes('-') && sep2.includes('-')) return `****-****-${last4}`;
      if (sep1.trim() === '' && sep2.trim() === '') return `**** **** ${last4}`;
      return match;
    },
  );

  // 3. Contiguous 12-digit number inside Identity Document context (skip if preceded by currency/invoice markers)
  if (identityCtx) {
    out = out.replace(
      /(?<![A-Za-z0-9₹$€£.-])(\d{12})(?![A-Za-z0-9.-])/g,
      (match) => maskAadhaar(match),
    );
  }

  // 4. Standalone PAN (strict lookarounds ensure 15-char GSTIN like 27AABCN1234F1Z5 is never matched)
  out = out.replace(
    /(?<![A-Za-z0-9])[A-Z]{5}\d{4}[A-Z](?![A-Za-z0-9])/g,
    (match) => maskPan(match),
  );

  // 5. US SSN (xxx-xx-xxxx)
  out = out.replace(
    /(?<![A-Za-z0-9-])\d{3}-\d{2}-(\d{4})(?![A-Za-z0-9-])/g,
    (_m, last4: string) => `***-**-${last4}`,
  );

  // 6. Keyword-anchored Passport number
  out = out.replace(
    /(\bpassport(?:\s*(?:no|num|number|id|#))?[\s:.-]{0,6})([A-Z]{1,2}\d{6,8})(?![A-Za-z0-9])/gi,
    (_m, prefix: string, num: string) => `${prefix}${maskPassport(num)}`,
  );

  // 7. Keyword-anchored Voter ID / EPIC
  out = out.replace(
    /(\b(?:voter(?:\s*id)?|epic)(?:\s*(?:no|num|number|id|#))?[\s:.-]{0,6})([A-Z]{3}\d{7})(?![A-Za-z0-9])/gi,
    (_m, prefix: string, num: string) => `${prefix}${maskPreservingSeparators(num, 4)}`,
  );
  if (identityCtx) {
    out = out.replace(
      /(?<![A-Za-z0-9])[A-Z]{3}\d{7}(?![A-Za-z0-9])/g,
      (match) => maskPreservingSeparators(match, 4),
    );
  }

  // 8. Keyword-anchored Driving License (Indian format e.g. TN01 20200012345 or MH1420110012345)
  out = out.replace(
    /(\b(?:dl|driving\s*licen[cs]e|driver'?s?\s*licen[cs]e)(?:\s*(?:no|num|number|id|#))?[\s:.-]{0,6})([A-Z]{2}[\s-]?\d{2}[\s-]?(?:19|20)\d{2}\d{7})(?![A-Za-z0-9])/gi,
    (_m, prefix: string, num: string) => `${prefix}${maskPreservingSeparators(num, 4)}`,
  );

  // 9. Keyword-anchored Bank Account Number (9-18 digits with optional spaces/hyphens)
  out = out.replace(
    /(\b(?:a\/c|acct|account(?:\s*(?:no|num|number|id|#))?)[\s:.-]{0,6})(\d[\d\s-]{7,20}\d)(?![\d-])/gi,
    (full, prefix: string, num: string) => {
      const digits = num.replace(/\D/g, '');
      if (digits.length < 9 || digits.length > 20) return full;
      return `${prefix}${maskAccountNumber(num)}`;
    },
  );
  if (bankCtx) {
    out = out.replace(
      /(?<![A-Za-z0-9₹$€£.-])(\d{11,18})(?![A-Za-z0-9.-])/g,
      (match) => maskAccountNumber(match),
    );
  }

  return out;
}

/**
 * Mask a structured extracted field value using document-type-aware rules.
 * Preserves null/empty values unchanged.
 */
export function maskSensitiveFieldValue(
  fieldKey: string,
  value: string | null | undefined,
  documentType?: string | null,
  ctx?: MaskContext,
): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed) return value;

  if (isAlreadyMasked(trimmed)) return value;

  // Bank account numbers are always masked to last 4.
  if (fieldKey === 'account_number') {
    return maskAccountNumber(trimmed);
  }

  // Identity Document numbers (Aadhaar, PAN, Passport, Voter ID, Driving License, SSN, etc.)
  if (fieldKey === 'document_number' && isIdentityDocumentContext({ ...ctx, documentType })) {
    if (looksLikeAadhaar(trimmed)) return maskAadhaar(trimmed);
    if (looksLikePan(trimmed)) return maskPan(trimmed);
    return maskPreservingSeparators(trimmed, 4);
  }

  // Explicitly recognizable Aadhaar/PAN/SSN even on misclassified documents (never masks GSTINs/invoices).
  if (looksLikeAadhaar(trimmed) && (fieldKey === 'document_number' || fieldKey === 'reference_number' || /[\s-]/.test(trimmed))) {
    return maskAadhaar(trimmed);
  }
  if (looksLikePan(trimmed)) {
    return maskPan(trimmed);
  }
  if (looksLikeSsn(trimmed)) {
    return maskPreservingSeparators(trimmed, 4);
  }

  return maskSensitiveText(value, { ...ctx, documentType });
}

/** Mask a document-level `documentNumber` field (e.g. displayed in Documents list, Search, Analytics). */
export function maskDocumentNumber(
  documentType: string | null | undefined,
  documentNumber: string | null | undefined,
  ctx?: MaskContext,
): string | undefined {
  if (documentNumber === null || documentNumber === undefined) return undefined;
  const trimmed = documentNumber.trim();
  if (!trimmed) return undefined;
  if (isAlreadyMasked(trimmed)) return trimmed;

  if (isIdentityDocumentContext({ ...ctx, documentType })) {
    if (looksLikeAadhaar(trimmed)) return maskAadhaar(trimmed);
    if (looksLikePan(trimmed)) return maskPan(trimmed);
    return maskPreservingSeparators(trimmed, 4);
  }
  if (looksLikeBankAccountInContext(trimmed, documentType)) {
    return maskAccountNumber(trimmed);
  }
  if (looksLikeAadhaar(trimmed) && /[\s-]/.test(trimmed)) {
    return maskAadhaar(trimmed);
  }
  if (looksLikePan(trimmed)) {
    return maskPan(trimmed);
  }
  if (looksLikeSsn(trimmed)) {
    return maskPreservingSeparators(trimmed, 4);
  }
  return maskSensitiveText(trimmed, { ...ctx, documentType });
}

/** Recursively mask sensitive strings inside log metadata objects without mutating originals. */
export function sanitizeLogMeta(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string') {
    return maskSensitiveText(value);
  }
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return { name: value.name, message: maskSensitiveText(value.message) };
  }
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogMeta(item, seen));
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_LOG_KEYS.has(k.toLowerCase())) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = sanitizeLogMeta(v, seen);
    }
  }
  return out;
}
