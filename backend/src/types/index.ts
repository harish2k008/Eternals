export type FrontendDocumentStatus = 'verified' | 'pending_review' | 'failed' | 'processing';
export type VerificationStatus = 'passed' | 'flagged' | 'mismatch' | 'failed' | 'pending';
export type FrontendFieldStatus = 'validated' | 'warning' | 'error' | 'missing' | 'pending';
export type ValidationCategory = 'mandatory_error' | 'optional_inconsistency' | 'informational_warning';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
}

export interface ExtractedValue {
  key: string;
  label: string;
  group: string;
  value: string | null;
  confidence: number;
  evidence: string | null;
  page: number;
}

export type WorkflowState =
  | 'PROCESSING'
  | 'PROCESSING_COMPLETED'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'VERIFICATION_FAILED';

export interface GeminiExecutionMeta {
  primaryModel: string;
  fallbackModel: string | null;
  modelUsed: string;
  fallbackUsed: boolean;
  attempts: number;
  retryDurationMs: number;
  finalOutcome: 'success' | 'fallback_success' | 'failed';
  responseStatus?: number;
  extractionMethod?: 'ai';
  recoveredFromErrorCode?: string;
  recoveredFromHttpStatus?: number;
  lastErrorCode?: string;
  lastHttpStatus?: number;
}

export interface InvoiceLineItem {
  description: string;
  quantity: number | null;
  unitPrice: number | null;
  taxPercent: number | null;
  taxAmount: number | null;
  discount: number | null;
  lineTotal: number | null;
  confidence?: number;
  page?: number;
}

export interface MathValidationCheck {
  id: string;
  label: string;
  formula: string;
  expected: number;
  actual: number;
  difference: number;
  tolerance: number;
  passed: boolean;
  taxInclusive?: boolean;
  affectedFields: string[];
  message: string;
}

export interface MathValidationReport {
  applicable: boolean;
  passed: boolean;
  taxInclusive: boolean;
  checks: MathValidationCheck[];
  failedCount: number;
  summary: string;
}

export interface ImageQualityIssue {
  code: 'blur' | 'low_resolution' | 'poor_readability' | 'partially_obscured' | 'orientation' | 'unreadable_image';
  severity: 'warning' | 'error';
  metric?: number;
  threshold?: number;
  message: string;
}

export interface ImageQualityReport {
  status: 'good' | 'warning' | 'poor' | 'skipped';
  needsReview: boolean;
  blurScore: number | null;
  width: number | null;
  height: number | null;
  contrastStd: number | null;
  meanBrightness: number | null;
  obscuredRatio: number | null;
  orientation: number | null;
  blurThreshold: number;
  issues: ImageQualityIssue[];
  summary: string;
}

export interface AiExtractionResponse {
  fields: Array<{
    key: string;
    value: string | null;
    confidence: number;
    evidence: string | null;
    page: number;
  }>;
  lineItems?: InvoiceLineItem[];
  containsHandwriting?: boolean;
  transcribedText?: string | null;
  handwritingUncertainty?: Array<{ excerpt: string; reason: string }>;
  missingFields: string[];
  suspiciousValues: Array<{ field: string; issue: string }>;
  summary: string;
  rawOutput?: unknown;
  meta?: GeminiExecutionMeta;
}

export interface AiClassificationResponse {
  documentType: string;
  vendor: string | null;
  documentNumber: string | null;
  confidence: number;
  language: string;
  summary: string;
  reasoning?: string;
  meta?: GeminiExecutionMeta;
}

export interface StageMessage {
  level: 'info' | 'warning' | 'error';
  text: string;
}

export interface StageState {
  id: string;
  order: number;
  name: string;
  shortName: string;
  description: string;
  icon: string;
  estimatedSeconds: number;
  status: 'completed' | 'active' | 'pending' | 'warning' | 'failed';
  progress: number;
  durationMs: number;
  startedAt?: string | null;
  finishedAt?: string | null;
  error?: string | null;
  output?: Record<string, unknown> | null;
  messages: StageMessage[];
}
