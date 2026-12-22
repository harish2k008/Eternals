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
    label: 'In Progress',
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
  Receipt: {
    tile: 'bg-cyan-50 text-cyan-600 border-cyan-100',
    soft: 'bg-cyan-50 text-cyan-700 border-cyan-200',
    text: 'text-cyan-700',
    hex: '#0891b2',
    chart: '#0891b2',
  },
  Certificate: {
    tile: 'bg-emerald-50 text-emerald-600 border-emerald-100',
    soft: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    text: 'text-emerald-700',
    hex: '#22c55e',
    chart: '#3b82f6',
  },
  'Identity Document': {
    tile: 'bg-indigo-50 text-indigo-600 border-indigo-100',
    soft: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    text: 'text-indigo-700',
    hex: '#6366f1',
    chart: '#6366f1',
  },
  Contract: {
    tile: 'bg-purple-50 text-purple-600 border-purple-100',
    soft: 'bg-purple-50 text-purple-700 border-purple-200',
    text: 'text-purple-700',
    hex: '#7c3aed',
    chart: '#7c3aed',
  },
  'Purchase Order': {
    tile: 'bg-sky-50 text-sky-600 border-sky-100',
    soft: 'bg-sky-50 text-sky-700 border-sky-200',
    text: 'text-sky-700',
    hex: '#0284c7',
    chart: '#0284c7',
  },
  'Bank Statement': {
    tile: 'bg-teal-50 text-teal-600 border-teal-100',
    soft: 'bg-teal-50 text-teal-700 border-teal-200',
    text: 'text-teal-700',
    hex: '#0f766e',
    chart: '#0f766e',
  },
  'Resume / CV': {
    tile: 'bg-pink-50 text-pink-600 border-pink-100',
    soft: 'bg-pink-50 text-pink-700 border-pink-200',
    text: 'text-pink-700',
    hex: '#db2777',
    chart: '#db2777',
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
