import type {
  PipelineStageDefinition,
  PipelineStageState,
  ProcessingStatus,
  StageIconKey,
  StageMessage,
  StageStatus,
} from '../types';

export const PIPELINE_STAGES: PipelineStageDefinition[] = [
  {
    id: 'ingestion',
    order: 1,
    name: 'Document Ingestion',
    shortName: 'Ingestion',
    description: 'Receive the file, register its checksum and store an immutable copy.',
    icon: 'ingest',
    estimatedSeconds: 1.2,
  },
  {
    id: 'preflight',
    order: 2,
    name: 'Pre-flight Validation',
    shortName: 'Pre-flight',
    description: 'Confirm format, size, page count and malware scan before processing.',
    icon: 'preflight',
    estimatedSeconds: 0.8,
  },
  {
    id: 'classification',
    order: 3,
    name: 'Document Classification',
    shortName: 'Classify',
    description: 'Assign the document type and the matching extraction schema.',
    icon: 'classify',
    estimatedSeconds: 1.6,
  },
  {
    id: 'ocr',
    order: 4,
    name: 'OCR Processing',
    shortName: 'OCR',
    description: 'Build a text layer and map layout regions page by page.',
    icon: 'ocr',
    estimatedSeconds: 8.4,
  },
  {
    id: 'extraction',
    order: 5,
    name: 'Data Extraction',
    shortName: 'Extract',
    description: 'Pull structured fields with per-field confidence scores.',
    icon: 'extract',
    estimatedSeconds: 5.2,
  },
  {
    id: 'deduplication',
    order: 6,
    name: 'Deduplication',
    shortName: 'Dedupe',
    description: 'Compare text, layout and field fingerprints against the workspace.',
    icon: 'dedupe',
    estimatedSeconds: 2.1,
  },
  {
    id: 'pii',
    order: 7,
    name: 'PII and Data Validation',
    shortName: 'PII & validation',
    description: 'Check formats, arithmetic, required fields and sensitive data rules.',
    icon: 'pii',
    estimatedSeconds: 2.8,
  },
  {
    id: 'comparison',
    order: 8,
    name: 'Cross-document Comparison',
    shortName: 'Compare',
    description: 'Reconcile shared fields with related invoices, forms and records.',
    icon: 'compare',
    estimatedSeconds: 3.4,
  },
  {
    id: 'retry',
    order: 9,
    name: 'Targeted Retry',
    shortName: 'Retry',
    description: 'Re-read only low-confidence fields with an alternate OCR pass.',
    icon: 'retry',
    estimatedSeconds: 2.9,
  },
  {
    id: 'review',
    order: 10,
    name: 'Human Review',
    shortName: 'Review',
    description: 'Route unresolved mismatches to a reviewer with source evidence.',
    icon: 'review',
    estimatedSeconds: 4.2,
  },
  {
    id: 'verification',
    order: 11,
    name: 'Final Verification',
    shortName: 'Verify',
    description: 'Seal the result, record the audit trail and publish the verified output.',
    icon: 'verify',
    estimatedSeconds: 1.1,
  },
];

export const STAGE_ICON_MAP: Record<StageIconKey, string> = {
  ingest: 'ingest',
  preflight: 'preflight',
  classify: 'classify',
  ocr: 'ocr',
  extract: 'extract',
  dedupe: 'dedupe',
  pii: 'pii',
  compare: 'compare',
  retry: 'retry',
  review: 'review',
  verify: 'verify',
};

const BASE_DURATION_MS: Record<string, number> = {
  ingestion: 840,
  preflight: 520,
  classification: 1180,
  ocr: 6240,
  extraction: 3890,
  deduplication: 1460,
  pii: 2180,
  comparison: 2740,
  retry: 3050,
  review: 4260,
  verification: 910,
};

export function stageBaseDuration(stageId: string, seed = 0): number {
  const base = BASE_DURATION_MS[stageId] ?? 1000;
  return Math.round(base * (0.86 + ((seed % 29) + 1) / 100));
}

function statusForStage(stage: PipelineStageDefinition, docStatus: ProcessingStatus): StageStatus {
  if (docStatus === 'verified') return 'completed';
  if (docStatus === 'pending_review') {
    if (stage.order <= 9) return 'completed';
    if (stage.order === 10) return 'warning';
    return 'pending';
  }
  if (docStatus === 'failed') {
    if (stage.order <= 6) return 'completed';
    if (stage.order === 7) return 'failed';
    return 'pending';
  }
  if (stage.order <= 3) return 'completed';
  if (stage.order === 4) return 'active';
  return 'pending';
}

function messagesForStage(
  stage: PipelineStageDefinition,
  status: StageStatus,
  docStatus: ProcessingStatus,
  durationMs: number,
): PipelineStageState['messages'] {
  const seconds = (durationMs / 1000).toFixed(1);
  if (status === 'completed') {
    switch (stage.id) {
      case 'ingestion':
        return [{ level: 'info', text: 'File checksum stored. Immutable copy created.' }];
      case 'preflight':
        return [{ level: 'info', text: 'Format, size and page count accepted. No threats found.' }];
      case 'classification':
        return [{ level: 'info', text: 'Document type and extraction schema assigned.' }];
      case 'ocr':
        return [{ level: 'info', text: 'Text layer and layout regions built for every page.' }];
      case 'extraction':
        return [{ level: 'info', text: 'Structured fields extracted with confidence scores.' }];
      case 'deduplication':
        return [
          {
            level: 'info',
            text: 'Compared against workspace fingerprints. No blocking duplicate found.',
          },
        ];
      case 'pii':
        return [{ level: 'info', text: 'Required fields, formats and arithmetic checks passed.' }];
      case 'comparison':
        return [{ level: 'info', text: 'Shared fields reconciled with related documents.' }];
      case 'retry':
        return [{ level: 'info', text: 'No retry required. All fields met the confidence threshold.' }];
      case 'review':
        return [
          {
            level: 'info',
            text:
              docStatus === 'pending_review'
                ? 'Reviewer approved the flagged fields against source evidence.'
                : 'No exceptions were raised. Human review was not required.',
          },
        ];
      case 'verification':
      default:
        return [{ level: 'info', text: `Verification sealed in ${seconds} s. Audit trail recorded.` }];
    }
  }
  if (status === 'warning') {
    return [
      { level: 'warning', text: 'Flagged fields need reviewer confirmation before release.' },
      { level: 'info', text: 'Source evidence has been attached to each flagged field.' },
    ];
  }
  if (status === 'failed') {
    return [
      { level: 'error', text: 'GSTIN and report total did not reconcile with the source record.' },
      { level: 'info', text: 'Processing stopped at validation. No verified output was published.' },
    ];
  }
  if (status === 'active') {
    return [
      { level: 'info', text: 'Stage in progress. Streaming page-level results.' },
      { level: 'info', text: 'This is a local demo simulation; no real OCR engine is running.' },
    ];
  }
  return [{ level: 'info', text: 'Waiting for the previous stage to complete.' }];
}

export function buildStageStates(
  docStatus: ProcessingStatus,
  seed = 0,
): PipelineStageState[] {
  return PIPELINE_STAGES.map((stage) => {
    const status = statusForStage(stage, docStatus);
    const durationMs =
      status === 'completed'
        ? stageBaseDuration(stage.id, seed + stage.order)
        : status === 'active'
          ? Math.round(stageBaseDuration(stage.id, seed) * 0.62)
          : 0;
    const progress = status === 'completed' ? 100 : status === 'active' ? 62 : 0;
    return {
      ...stage,
      status,
      progress,
      durationMs,
      messages: messagesForStage(stage, status, docStatus, durationMs),
    };
  });
}

export function resetStageStates(): PipelineStageState[] {
  return PIPELINE_STAGES.map((stage, index) => ({
    ...stage,
    status: index === 0 ? 'active' : 'pending',
    progress: index === 0 ? 5 : 0,
    durationMs: 0,
    messages: messagesForStage(stage, index === 0 ? 'active' : 'pending', 'processing', 0),
  }));
}

export function completedStageMessages(stageId: string, durationMs: number): StageMessage[] {
  const stage = PIPELINE_STAGES.find((item) => item.id === stageId);
  if (!stage) return [];
  return messagesForStage(stage, 'completed', 'verified', durationMs);
}

export function overallPipelineProgress(stages: PipelineStageState[]): number {
  if (stages.length === 0) return 0;
  return Math.round(stages.reduce((sum, stage) => sum + stage.progress, 0) / stages.length);
}
