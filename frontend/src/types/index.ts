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
  imageQualityScore?: number | null;
  imageQualityStatus?: 'good' | 'warning' | 'poor' | 'skipped' | string | null;
  imageQualityIssues?: ImageQualityIssue[] | null;
  imageQualityNeedsReview?: boolean;
  humanReviewRequired?: boolean;
  sensitivityLevel?: 'low' | 'medium' | 'high' | string;
  verificationDecision?: string | null;
  verificationReason?: string | null;
  errorMessage?: string | null;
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
  code: string;
  severity: 'warning' | 'error';
  metric?: number;
  threshold?: number;
  message: string;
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
  readAt?: string | null;
  dismissedAt?: string | null;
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
  isMasked?: boolean;
}

export interface ExtractionResult {
  documentId?: string;
  documentName?: string;
  ready: boolean;
  workflowState?: WorkflowState | string;
  verification?: VerificationStatus;
  documentStatus?: string;
  humanReviewRequired?: boolean;
  approvedAt?: string | null;
  finalVerifiedAt?: string | null;
  imageQualityScore?: number | null;
  imageQualityStatus?: string | null;
  imageQualityIssues?: ImageQualityIssue[] | null;
  imageQualityNeedsReview?: boolean;
  extractionId?: string | null;
  version?: number;
  documentType?: string | null;
  model?: string | null;
  summary?: string | null;
  rawText?: string | null;
  containsHandwriting?: boolean;
  handwritingUncertainty?: Array<{ excerpt: string; reason: string }>;
  hasUnreadableMarkers?: boolean;
  createdAt?: string | null;
  fields: ExtractedField[];
  groups: Array<{ name: string; fields: ExtractedField[] }>;
  lineItems?: InvoiceLineItem[];
  mathValidation?: MathValidationReport | null;
  flaggedCount: number;
  averageConfidence: number;
  missingFields?: string[];
  suspiciousValues?: Array<{ field: string; issue: string }>;
  textLength?: number;
  rawOutput?: unknown;
}

export type ValidationCategory =
  | 'mandatory_error'
  | 'optional_inconsistency'
  | 'informational_warning';

export interface ValidationRuleRow {
  id: string;
  rule: string;
  fieldKey: string | null;
  severity: 'info' | 'warning' | 'error';
  category?: ValidationCategory | null;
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

export interface DateComparisonContext {
  issueDateLabel: string;
  issueDateValue: string;
  issueDatePage?: number;
  issueDateRegionId?: string;
  dueDateLabel: string;
  dueDateValue: string;
  dueDatePage?: number;
  dueDateRegionId?: string;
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
  isMasked?: boolean;
  isFlagged?: boolean;
  needsAttention?: boolean;
  issueCategory?: string;
  validationCategory?: ValidationCategory;
  comparisonDates?: DateComparisonContext;
  expectedRequirement?: string;
  reviewerGuidance?: string;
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
  id?: string;
  reviewCaseId?: string;
  documentId: string;
  workflowState?: string;
  sensitivityLevel?: 'low' | 'medium' | 'high' | string;
  verificationDecision?: string | null;
  verificationReason?: string | null;
  attentionSummary?: string;
  attentionReasons?: string[];
  classificationNeedsReview?: boolean;
  imageQualityScore?: number | null;
  imageQualityStatus?: string | null;
  imageQualityIssues?: ImageQualityIssue[] | null;
  imageQualityNeedsReview?: boolean;
  mathValidation?: MathValidationReport | null;
  priority: ReviewPriority;
  flags: ReviewFlag[];
  allFields?: ReviewFlag[];
  totalFieldsCount?: number;
  totalFlaggedCount?: number;
  attentionCount?: number;
  resolvedCount?: number;
  unresolvedCount?: number;
  canAccept?: boolean;
  blockingReasons?: string[];
  validationSummary?: {
    mandatoryErrors: number;
    optionalInconsistencies: number;
    informationalWarnings: number;
  };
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

export type AnalyticsRange = '7d' | '30d' | '90d' | '6m' | 'all';

export interface AnalyticsFilterParams {
  range?: AnalyticsRange;
  from?: string;
  to?: string;
  type?: DocumentType | '';
  status?: 'all' | 'verified' | 'pending_review' | 'rejected' | 'failed' | 'processing';
}

export interface AnalyticsStatusDatum {
  key: string;
  name: string;
  value: number;
  color: string;
}

export interface AnalyticsOverview {
  summary: {
    total: number;
    verified: number;
    pendingReview: number;
    rejected: number;
    failed: number;
    failedProcessingAttempts: number;
    processing: number;
    successRate: number;
    acceptedReviews: number;
    rejectedReviews: number;
  };
  typeDistribution: Array<{ name: string; value: number; color: string }>;
  statusDistribution: AnalyticsStatusDatum[];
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
    failedRuns: number;
    exportsGenerated: number;
  };
}

export interface AnalyticsTrends {
  daily: Array<{ day: string; documents: number; successful: number; flagged: number; failed: number }>;
  monthly: Array<{ month: string; processed: number; successRate: number }>;
  failureTrends: Array<{ month: string; failed: number; flagged: number }>;
  uploadsOverTime: Array<{
    period: string;
    uploaded: number;
    verified: number;
    pendingReview: number;
    rejected: number;
    failed: number;
  }>;
  reviewTrends: Array<{ period: string; accepted: number; rejected: number; total: number }>;
  processingTrends: Array<{ period: string; succeeded: number; failed: number }>;
  durationByType: Array<{ type: string; seconds: number }>;
  weeklyProcessedTotal: number;
  weeklyVerifiedTotal: number;
}

export interface SecuritySummaryPayload {
  supportedFormats: string[];
  serverMaxUploadMb: number;
  sessionDuration: string;
  account: {
    id: string;
    fullName: string;
    email: string;
    role: string;
    createdAt: string;
    updatedAt: string;
  };
  storage: {
    documentCount: number;
    totalBytes: number;
  };
  lastLoginAt: string | null;
  lastPasswordChangedAt: string | null;
  recentSecurityEvents: Array<{
    id: string;
    action: string;
    title: string;
    detail: string;
    createdAt: string;
  }>;
}

export interface SensitivityPolicy {
  low: 'auto_if_valid' | 'human_review';
  medium: 'auto_if_valid' | 'human_review';
  high: 'auto_if_valid' | 'human_review';
}

export interface ProcessingPreferences {
  autoClassify: boolean;
  targetedRetry: boolean;
  requireSensitiveApproval?: boolean;
  sensitivityPolicy?: SensitivityPolicy;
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
