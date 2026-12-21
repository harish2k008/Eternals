export type DocumentType = 'Invoice' | 'Certificate' | 'Form' | 'Report' | 'Other';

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
  source: SourceChannel;
  uploadedBy: string;
  vendor?: string;
  documentNumber?: string;
  amount?: number;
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
  messages: StageMessage[];
}

export type ExtractionFieldStatus = 'validated' | 'warning' | 'error' | 'missing' | 'pending';

export interface ExtractedField {
  id: string;
  group: string;
  label: string;
  value: string;
  confidence: number;
  status: ExtractionFieldStatus;
  regionId: string;
  suggestedValue?: string;
  note?: string;
}

export interface ExtractionResult {
  ready: boolean;
  fields: ExtractedField[];
  groups: Array<{ name: string; fields: ExtractedField[] }>;
  flaggedCount: number;
  averageConfidence: number;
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
  extractedValue: string;
  suggestedValue?: string;
  confidence: number;
  issue: string;
  explanation: string;
  severity: ReviewPriority;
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
  priority: ReviewPriority;
  flags: ReviewFlag[];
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

export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface ToastMessage {
  id: string;
  message: string;
  tone: ToastTone;
}
