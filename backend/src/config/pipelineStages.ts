export interface PipelineStageDefinition {
  id: string;
  order: number;
  name: string;
  shortName: string;
  description: string;
  icon:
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
  estimatedSeconds: number;
}

export const PIPELINE_STAGES: PipelineStageDefinition[] = [
  { id: 'ingestion', order: 1, name: 'Document Ingestion', shortName: 'Ingestion', description: 'Receive the file, register its checksum and store an immutable copy.', icon: 'ingest', estimatedSeconds: 1.2 },
  { id: 'preflight', order: 2, name: 'Pre-flight Validation', shortName: 'Pre-flight', description: 'Confirm format, size, page count and file signature before processing.', icon: 'preflight', estimatedSeconds: 0.8 },
  { id: 'classification', order: 3, name: 'Document Classification', shortName: 'Classify', description: 'Assign the document type and the matching extraction schema.', icon: 'classify', estimatedSeconds: 1.6 },
  { id: 'ocr', order: 4, name: 'OCR Processing', shortName: 'OCR', description: 'Build a text layer and map layout regions page by page.', icon: 'ocr', estimatedSeconds: 8.4 },
  { id: 'extraction', order: 5, name: 'Data Extraction', shortName: 'Extract', description: 'Pull structured fields with per-field confidence scores.', icon: 'extract', estimatedSeconds: 5.2 },
  { id: 'deduplication', order: 6, name: 'Deduplication', shortName: 'Dedupe', description: 'Compare text, layout and field fingerprints against the workspace.', icon: 'dedupe', estimatedSeconds: 2.1 },
  { id: 'pii', order: 7, name: 'PII and Data Validation', shortName: 'PII & validation', description: 'Check formats, arithmetic, required fields and sensitive data rules.', icon: 'pii', estimatedSeconds: 2.8 },
  { id: 'comparison', order: 8, name: 'Cross-document Comparison', shortName: 'Compare', description: 'Reconcile shared fields with related invoices, forms and records.', icon: 'compare', estimatedSeconds: 3.4 },
  { id: 'retry', order: 9, name: 'Targeted Retry', shortName: 'Retry', description: 'Re-read only low-confidence fields with an alternate extraction pass.', icon: 'retry', estimatedSeconds: 2.9 },
  { id: 'review', order: 10, name: 'Human Review', shortName: 'Review', description: 'Route unresolved mismatches to a reviewer with source evidence.', icon: 'review', estimatedSeconds: 4.2 },
  { id: 'verification', order: 11, name: 'Final Verification', shortName: 'Verify', description: 'Seal the result, record the audit trail and publish the verified output.', icon: 'verify', estimatedSeconds: 1.1 },
];

export const PIPELINE_STAGE_IDS = PIPELINE_STAGES.map((stage) => stage.id);
