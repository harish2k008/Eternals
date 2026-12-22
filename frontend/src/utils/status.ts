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
    className: 'border-emerald-200/90 bg-emerald-50 text-emerald-800',
    dotClassName: 'bg-emerald-600',
  },
  pending_review: {
    label: 'Pending review',
    className: 'border-amber-200/90 bg-amber-50 text-amber-800',
    dotClassName: 'bg-amber-600',
  },
  failed: {
    label: 'Failed',
    className: 'border-red-200/90 bg-red-50 text-red-800',
    dotClassName: 'bg-red-600',
  },
  processing: {
    label: 'In progress',
    className: 'border-zinc-300 bg-zinc-100 text-zinc-700',
    dotClassName: 'bg-zinc-600',
  },
};

export const verificationStatusMeta: Record<VerificationStatus, StatusMeta> = {
  passed: {
    label: 'Passed',
    className: 'border-emerald-200/90 bg-emerald-50 text-emerald-800',
    dotClassName: 'bg-emerald-600',
  },
  flagged: {
    label: 'Flagged',
    className: 'border-amber-200/90 bg-amber-50 text-amber-800',
    dotClassName: 'bg-amber-600',
  },
  mismatch: {
    label: 'Mismatch',
    className: 'border-orange-200/90 bg-orange-50 text-orange-800',
    dotClassName: 'bg-orange-600',
  },
  failed: {
    label: 'Failed',
    className: 'border-red-200/90 bg-red-50 text-red-800',
    dotClassName: 'bg-red-600',
  },
  pending: {
    label: 'Pending',
    className: 'border-zinc-200 bg-surface text-zinc-600',
    dotClassName: 'bg-zinc-400',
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
    tile: 'bg-slate-100 text-slate-600 border-slate-200/80',
    soft: 'bg-slate-50 text-slate-700 border-slate-200',
    text: 'text-slate-700',
    hex: '#334155',
    chart: '#1f242d',
  },
  Receipt: {
    tile: 'bg-slate-100 text-slate-600 border-slate-200/80',
    soft: 'bg-slate-50 text-slate-700 border-slate-200',
    text: 'text-slate-700',
    hex: '#0f766e',
    chart: '#0f766e',
  },
  Certificate: {
    tile: 'bg-slate-100 text-slate-600 border-slate-200/80',
    soft: 'bg-slate-50 text-slate-700 border-slate-200',
    text: 'text-slate-700',
    hex: '#047857',
    chart: '#059669',
  },
  'Identity Document': {
    tile: 'bg-slate-100 text-slate-600 border-slate-200/80',
    soft: 'bg-slate-50 text-slate-700 border-slate-200',
    text: 'text-slate-700',
    hex: '#1d4ed8',
    chart: '#3b82f6',
  },
  Contract: {
    tile: 'bg-slate-100 text-slate-600 border-slate-200/80',
    soft: 'bg-slate-50 text-slate-700 border-slate-200',
    text: 'text-slate-700',
    hex: '#475569',
    chart: '#475569',
  },
  'Purchase Order': {
    tile: 'bg-slate-100 text-slate-600 border-slate-200/80',
    soft: 'bg-slate-50 text-slate-700 border-slate-200',
    text: 'text-slate-700',
    hex: '#0369a1',
    chart: '#0284c7',
  },
  'Bank Statement': {
    tile: 'bg-slate-100 text-slate-600 border-slate-200/80',
    soft: 'bg-slate-50 text-slate-700 border-slate-200',
    text: 'text-slate-700',
    hex: '#115e59',
    chart: '#14b8a6',
  },
  'Resume / CV': {
    tile: 'bg-slate-100 text-slate-600 border-slate-200/80',
    soft: 'bg-slate-50 text-slate-700 border-slate-200',
    text: 'text-slate-700',
    hex: '#64748b',
    chart: '#64748b',
  },
  Form: {
    tile: 'bg-slate-100 text-slate-600 border-slate-200/80',
    soft: 'bg-slate-50 text-slate-700 border-slate-200',
    text: 'text-slate-700',
    hex: '#b45309',
    chart: '#d97706',
  },
  Report: {
    tile: 'bg-slate-100 text-slate-600 border-slate-200/80',
    soft: 'bg-slate-50 text-slate-700 border-slate-200',
    text: 'text-slate-700',
    hex: '#64748b',
    chart: '#94a3b8',
  },
  Other: {
    tile: 'bg-slate-100 text-slate-500 border-slate-200/80',
    soft: 'bg-slate-50 text-slate-600 border-slate-200',
    text: 'text-slate-600',
    hex: '#94a3b8',
    chart: '#cbd5e1',
  },
};

export const activityKindTone: Record<
  ActivityKind,
  { tile: string; iconColor: string }
> = {
  upload: { tile: 'bg-slate-50 border-slate-200', iconColor: 'text-slate-600' },
  classification: {
    tile: 'bg-slate-50 border-slate-200',
    iconColor: 'text-slate-600',
  },
  ocr: { tile: 'bg-slate-50 border-slate-200', iconColor: 'text-slate-600' },
  extraction: {
    tile: 'bg-slate-50 border-slate-200',
    iconColor: 'text-slate-600',
  },
  duplicate: {
    tile: 'bg-amber-50/70 border-amber-200',
    iconColor: 'text-amber-700',
  },
  validation: {
    tile: 'bg-emerald-50/70 border-emerald-200',
    iconColor: 'text-emerald-700',
  },
  review: {
    tile: 'bg-amber-50/70 border-amber-200',
    iconColor: 'text-amber-700',
  },
};

export const priorityMeta = {
  High: 'border-red-200 bg-red-50 text-red-700',
  Medium: 'border-amber-200 bg-amber-50 text-amber-700',
  Low: 'border-slate-200 bg-slate-50 text-slate-600',
} as const;
