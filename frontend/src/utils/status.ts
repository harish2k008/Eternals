import type {
  ActivityKind,
  DocumentType,
  ExtractionFieldStatus,
  ProcessingStatus,
  VerificationStatus,
} from '../types';

export interface StatusMeta {
  label: string;
  className: string;
  dotClassName: string;
}

export const processingStatusMeta: Record<ProcessingStatus, StatusMeta> = {
  verified: {
    label: 'Verified',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    dotClassName: 'bg-emerald-500',
  },
  pending_review: {
    label: 'Pending review',
    className: 'border-amber-200 bg-amber-50 text-amber-700',
    dotClassName: 'bg-amber-500',
  },
  failed: {
    label: 'Failed',
    className: 'border-red-200 bg-red-50 text-red-700',
    dotClassName: 'bg-red-500',
  },
  processing: {
    label: 'Processing',
    className: 'border-blue-200 bg-blue-50 text-blue-700',
    dotClassName: 'bg-blue-500',
  },
};

export const verificationStatusMeta: Record<VerificationStatus, StatusMeta> = {
  passed: {
    label: 'Passed',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    dotClassName: 'bg-emerald-500',
  },
  flagged: {
    label: 'Flagged',
    className: 'border-amber-200 bg-amber-50 text-amber-700',
    dotClassName: 'bg-amber-500',
  },
  mismatch: {
    label: 'Mismatch',
    className: 'border-orange-200 bg-orange-50 text-orange-700',
    dotClassName: 'bg-orange-500',
  },
  failed: {
    label: 'Failed',
    className: 'border-red-200 bg-red-50 text-red-700',
    dotClassName: 'bg-red-500',
  },
  pending: {
    label: 'Pending',
    className: 'border-slate-200 bg-slate-50 text-slate-600',
    dotClassName: 'bg-slate-400',
  },
};

export const extractionStatusMeta: Record<
  ExtractionFieldStatus,
  { label: string; className: string }
> = {
  validated: {
    label: 'Validated',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  warning: {
    label: 'Review',
    className: 'border-amber-200 bg-amber-50 text-amber-700',
  },
  error: {
    label: 'Mismatch',
    className: 'border-red-200 bg-red-50 text-red-700',
  },
  missing: {
    label: 'Missing',
    className: 'border-orange-200 bg-orange-50 text-orange-700',
  },
  pending: {
    label: 'Pending',
    className: 'border-slate-200 bg-slate-50 text-slate-600',
  },
};

export const documentTypeTone: Record<
  DocumentType,
  { tile: string; soft: string; text: string; hex: string; chart: string }
> = {
  Invoice: {
    tile: 'bg-blue-50 text-blue-600 border-blue-100',
    soft: 'bg-blue-50 text-blue-700 border-blue-200',
    text: 'text-blue-700',
    hex: '#3b82f6',
    chart: '#1f2937',
  },
  Certificate: {
    tile: 'bg-emerald-50 text-emerald-600 border-emerald-100',
    soft: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    text: 'text-emerald-700',
    hex: '#22c55e',
    chart: '#3b82f6',
  },
  Form: {
    tile: 'bg-amber-50 text-amber-600 border-amber-100',
    soft: 'bg-amber-50 text-amber-700 border-amber-200',
    text: 'text-amber-700',
    hex: '#f59e0b',
    chart: '#f59e0b',
  },
  Report: {
    tile: 'bg-slate-100 text-slate-700 border-slate-200',
    soft: 'bg-slate-100 text-slate-700 border-slate-200',
    text: 'text-slate-700',
    hex: '#64748b',
    chart: '#22c55e',
  },
  Other: {
    tile: 'bg-violet-50 text-violet-600 border-violet-100',
    soft: 'bg-violet-50 text-violet-700 border-violet-200',
    text: 'text-violet-700',
    hex: '#8b5cf6',
    chart: '#cbd5e1',
  },
};

export const activityKindTone: Record<
  ActivityKind,
  { tile: string; iconColor: string }
> = {
  upload: { tile: 'bg-blue-50 border-blue-100', iconColor: 'text-blue-600' },
  classification: {
    tile: 'bg-violet-50 border-violet-100',
    iconColor: 'text-violet-600',
  },
  ocr: { tile: 'bg-slate-100 border-slate-200', iconColor: 'text-slate-700' },
  extraction: {
    tile: 'bg-cyan-50 border-cyan-100',
    iconColor: 'text-cyan-700',
  },
  duplicate: {
    tile: 'bg-amber-50 border-amber-100',
    iconColor: 'text-amber-600',
  },
  validation: {
    tile: 'bg-emerald-50 border-emerald-100',
    iconColor: 'text-emerald-600',
  },
  review: {
    tile: 'bg-orange-50 border-orange-100',
    iconColor: 'text-orange-600',
  },
};

export const priorityMeta = {
  High: 'border-red-200 bg-red-50 text-red-700',
  Medium: 'border-amber-200 bg-amber-50 text-amber-700',
  Low: 'border-slate-200 bg-slate-50 text-slate-600',
} as const;
