export const DOCUMENT_TYPES = [
  'Invoice',
  'Receipt',
  'Certificate',
  'Identity Document',
  'Contract',
  'Purchase Order',
  'Bank Statement',
  'Resume / CV',
  'Form',
  'Report',
  'Other',
] as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export type ProcessingStatus = 'verified' | 'pending_review' | 'failed' | 'processing';

export type VerificationStatus = 'passed' | 'flagged' | 'mismatch' | 'failed' | 'pending';

export type SourceChannel = 'Web upload' | 'Email intake' | 'API upload' | 'Scanner';

export type DocumentSortKey =
  | 'name'
  | 'type'
  | 'uploadedAt'
  | 'sizeBytes'
  | 'status'
  | 'verification';

export type SortDirection = 'asc' | 'desc';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  createdAt?: string;
}

export type WorkflowState =
  | 'PROCESSING'
  | 'PROCESSING_COMPLETED'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'VERIFICATION_FAILED';

export interface DocumentItem {
  id: string;
  name: string;
  type: DocumentType;
  uploadedAt: string;
  sizeBytes: number;
  pages: number;
  status: ProcessingStatus;
  verification: VerificationStatus;
  confidence: number;
  classificationConfidence?: number | null;
  classificationReason?: string | null;
  classificationSource?: string | null;
  classificationNeedsReview?: boolean;
  classificationMeta?: Record<string, unknown> | null;
  source: SourceChannel | string;
  uploadedBy: string;
  vendor?: string;
  documentNumber?: string;
  amount?: number;
  rawStatus?: string;
  workflowState?: WorkflowState | string;
  approvedBy?: string | null;
  approvedAt?: string | null;
  finalVerifiedAt?: string | null;
  mimeType?: string;
  extension?: string;
  errorMessage?: string | null;
}

export type ActivityKind =
  | 'upload'
  | 'classification'
  | 'ocr'
  | 'extraction'
  | 'duplicate'
  | 'validation'
  | 'review';

export interface ActivityEvent {
  id: string;
  kind: ActivityKind;
  title: string;
  detail: string;
  documentId?: string;
  documentName: string;
  timestamp: string;
}

export type StageStatus = 'completed' | 'active' | 'pending' | 'warning' | 'failed';

export type StageIconKey =
  | 'ingest'
  | 'preflight'
  | 'classify'
  | 'ocr'
  | 'extract'
  | 'dedupe'
  | 'pii'
  | 'compare'
  | 'retry'
  | 'review'
  | 'verify';

export interface StageMessage {
  level: 'info' | 'warning' | 'error';
  text: string;
}

export interface PipelineStageDefinition {
  id: string;
  order: number;
  name: string;
  shortName: string;
  description: string;
  icon: StageIconKey;
  estimatedSeconds: number;
}

export interface PipelineStageState extends PipelineStageDefinition {
  status: StageStatus;
  progress: number;
  durationMs: number;
  startedAt?: string | null;
  finishedAt?: string | null;
  error?: string | null;
  output?: Record<string, unknown> | null;
  messages: StageMessage[];
}

export interface ProcessingJobSummary {
  id: string;
  documentId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  stage: string;
  progress: number;
  stages: PipelineStageState[];
  error: string | null;
  attempts: number;
  durationMs: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentPipelinePayload {
  documentId: string;
  documentName: string;
  documentStatus: string;
  job: ProcessingJobSummary | null;
  stages: PipelineStageState[];
  history: Array<{
    id: string;
    status: string;
    stage: string;
    progress: number;
    error: string | null;
    durationMs: number | null;
    createdAt: string;
    finishedAt: string | null;
  }>;
}

export type ExtractionFieldStatus = 'validated' | 'warning' | 'error' | 'missing' | 'pending';

export interface ExtractedField {
  id: string;
  fieldKey?: string;
  group: string;
  label: string;
  value: string;
  confidence: number;
  status: ExtractionFieldStatus;
  regionId: string;
  suggestedValue?: string;
  note?: string;
  evidence?: string;
  page?: number;
  correctedBy?: string;
  correctedAt?: string;
  originalValue?: string;
  reviewStatus?: string;
  reviewDecision?: string;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  correctionReason?: string;
}

export interface ExtractionResult {
  documentId?: string;
  documentName?: string;
  ready: boolean;
  extractionId?: string | null;
  version?: number;
  documentType?: string | null;
  model?: string | null;
  summary?: string | null;
  createdAt?: string | null;
  fields: ExtractedField[];
  groups: Array<{ name: string; fields: ExtractedField[] }>;
  flaggedCount: number;
  averageConfidence: number;
  missingFields?: string[];
  suspiciousValues?: Array<{ field: string; issue: string }>;
  textLength?: number;
  rawOutput?: unknown;
}

export interface ValidationRuleRow {
  id: string;
  rule: string;
  fieldKey: string | null;
  severity: 'info' | 'warning' | 'error';
  passed: boolean;
  message: string;
  createdAt: string;
}

export interface ValidationPayload {
  documentId: string;
  ready: boolean;
  verification: VerificationStatus;
  documentStatus?: string;
  results: ValidationRuleRow[];
}

export type ReviewPriority = 'High' | 'Medium' | 'Low';

export interface ReviewEvidence {
  label: string;
  documentName: string;
  reference: string;
  snippet: string;
}

export interface ReviewFlag {
  id: string;
  fieldId: string;
  fieldLabel: string;
  group?: string;
  extractedValue: string;
  originalValue?: string;
  suggestedValue?: string;
  confidence: number;
  status?: string;
  reviewStatus?: string;
  reviewDecision?: string;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  correctionReason?: string;
  isRequired?: boolean;
  issue: string;
  reasonForReview?: string;
  explanation: string;
  severity: ReviewPriority;
  page?: number;
  regionId?: string;
  evidence: ReviewEvidence[];
}

export interface ReviewHistoryItem {
  id: string;
  action: string;
  actor: string;
  timestamp: string;
  note?: string;
}

export interface ReviewCase {
  documentId: string;
  workflowState?: string;
  classificationNeedsReview?: boolean;
  priority: ReviewPriority;
  flags: ReviewFlag[];
  totalFlaggedCount?: number;
  resolvedCount?: number;
  unresolvedCount?: number;
  canFinalizeApproval?: boolean;
  submittedAt: string;
  history: ReviewHistoryItem[];
}

export interface ReviewDecision {
  documentId: string;
  decision: 'approved' | 'rejected';
  comments: string;
  reviewer: string;
  decidedAt: string;
}

export interface ComparisonFieldDef {
  id: string;
  label: string;
  group: string;
  reference: string;
}

export interface ComparableDocumentDef {
  docId: string;
  role: string;
  values: Record<string, string | undefined>;
}

export type ComparisonCellStatus = 'match' | 'mismatch' | 'missing';

export interface ComparisonRow {
  fieldId: string;
  label: string;
  group: string;
  reference: string;
  result: ComparisonCellStatus;
  cells: Array<{
    docId: string;
    value?: string;
    status: ComparisonCellStatus;
  }>;
}

export interface DuplicatePairResult {
  key: string;
  firstId: string;
  secondId: string;
  similarity: number;
  verdict: 'near' | 'clear';
  note: string;
}

export interface ComparisonResult {
  rows: ComparisonRow[];
  summary: {
    total: number;
    match: number;
    mismatch: number;
    missing: number;
  };
  duplicates: DuplicatePairResult[];
  duplicateSummary: {
    exact: number;
    near: number;
    cleared: number;
  };
}

export interface ComparisonCandidatesPayload {
  documents: DocumentItem[];
  candidates: Record<string, ComparableDocumentDef>;
  candidateIds: string[];
  fields: ComparisonFieldDef[];
}

export interface AnalyticsOverview {
  summary: {
    total: number;
    verified: number;
    pendingReview: number;
    failed: number;
    processing: number;
    successRate: number;
  };
  typeDistribution: Array<{ name: string; value: number; color: string }>;
  duplicates: {
    exact: number;
    near: number;
    rate: number;
    prevented: number;
    clusters: Array<{
      name: string;
      match: string;
      similarity: number;
      verdict: string;
      tone: 'red' | 'amber' | 'green';
    }>;
  };
  processing: {
    avgDurationMs: number;
    medianDurationMs: number;
    completedRuns: number;
    exportsGenerated: number;
  };
}

export interface AnalyticsTrends {
  daily: Array<{ day: string; documents: number; successful: number; flagged: number; failed: number }>;
  monthly: Array<{ month: string; processed: number; successRate: number }>;
  failureTrends: Array<{ month: string; failed: number; flagged: number }>;
  durationByType: Array<{ type: string; seconds: number }>;
  weeklyProcessedTotal: number;
  weeklyVerifiedTotal: number;
}

export interface ProcessingPreferences {
  autoClassify: boolean;
  targetedRetry: boolean;
  confidenceThreshold: number;
  retryAttempts: number;
  ocrLanguage: string;
  duplicateSensitivity: 'low' | 'medium' | 'high';
  maxConcurrency: number;
}

export interface DocumentRules {
  enabledTypes: Record<DocumentType, boolean>;
  maxFileSizeMb: number;
  outputFormat: 'structured-json' | 'key-value' | 'custom-schema';
  dateFormat: 'MMM DD, YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD';
  redactPii: boolean;
}

export interface NotificationSettings {
  channels: {
    email: boolean;
    inApp: boolean;
  };
  events: {
    reviewAssigned: boolean;
    validationFailed: boolean;
    duplicateDetected: boolean;
    processingComplete: boolean;
    weeklyDigest: boolean;
  };
}

export interface SecuritySettings {
  twoFactor: boolean;
  sessionTimeout: number;
  apiAccess: boolean;
  loginAlerts: boolean;
}

export interface UserProfile {
  fullName: string;
  email: string;
  role: string;
  department: string;
  timezone: string;
  language: string;
}

export interface AppSettings {
  profile: UserProfile;
  processing: ProcessingPreferences;
  documents: DocumentRules;
  notifications: NotificationSettings;
  security: SecuritySettings;
}

export interface AiStatusPayload {
  configured: boolean;
  model: string;
  provider: string;
  message: string;
}

export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface ToastMessage {
  id: string;
  message: string;
  tone: ToastTone;
}
