export type FrontendDocumentStatus = 'verified' | 'pending_review' | 'failed' | 'processing';
export type VerificationStatus = 'passed' | 'flagged' | 'mismatch' | 'failed' | 'pending';
export type FrontendFieldStatus = 'validated' | 'warning' | 'error' | 'missing' | 'pending';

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

export interface AiExtractionResponse {
  fields: Array<{
    key: string;
    value: string | null;
    confidence: number;
    evidence: string | null;
    page: number;
  }>;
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
