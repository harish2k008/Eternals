import type { DocumentItem, DocumentType } from '../types';

export interface DailyProcessingDatum {
  day: string;
  documents: number;
  successful: number;
  flagged: number;
  failed: number;
}

export const dashboardTrendData: DailyProcessingDatum[] = [
  { day: 'Mon', documents: 3, successful: 2, flagged: 1, failed: 0 },
  { day: 'Tue', documents: 4, successful: 3, flagged: 1, failed: 0 },
  { day: 'Wed', documents: 2, successful: 2, flagged: 0, failed: 0 },
  { day: 'Thu', documents: 3, successful: 2, flagged: 1, failed: 0 },
  { day: 'Fri', documents: 4, successful: 3, flagged: 0, failed: 1 },
  { day: 'Sat', documents: 2, successful: 1, flagged: 1, failed: 0 },
  { day: 'Sun', documents: 2, successful: 1, flagged: 0, failed: 1 },
];

export const verificationTrendData = dashboardTrendData.map((item) => ({
  day: item.day,
  successful: item.successful,
  flagged: item.flagged,
  failed: item.failed,
}));

export const weeklyProcessedTotal = dashboardTrendData.reduce(
  (sum, item) => sum + item.documents,
  0,
);

export const weeklyVerifiedTotal = dashboardTrendData.reduce(
  (sum, item) => sum + item.successful,
  0,
);

export const monthlyThroughputData = [
  { month: 'Jul', processed: 2, successRate: 50.0 },
  { month: 'Aug', processed: 3, successRate: 66.7 },
  { month: 'Sep', processed: 3, successRate: 66.7 },
  { month: 'Oct', processed: 4, successRate: 75.0 },
  { month: 'Nov', processed: 4, successRate: 75.0 },
  { month: 'Dec', processed: 4, successRate: 75.0 },
];

export const failureTrendData = [
  { month: 'Jul', failed: 1, flagged: 1 },
  { month: 'Aug', failed: 0, flagged: 1 },
  { month: 'Sep', failed: 0, flagged: 1 },
  { month: 'Oct', failed: 1, flagged: 0 },
  { month: 'Nov', failed: 0, flagged: 1 },
  { month: 'Dec', failed: 0, flagged: 0 },
];

export const durationByTypeData = [
  { type: 'Form', seconds: 29 },
  { type: 'Other', seconds: 33 },
  { type: 'Invoice', seconds: 38 },
  { type: 'Certificate', seconds: 46 },
  { type: 'Report', seconds: 54 },
];

export const duplicateStats = {
  exact: 0,
  near: 2,
  rate: 10.0,
  prevented: 0,
  clusters: [
    {
      name: 'Apex Compliance Ltd. · CERT-0193',
      match: 'CERT-2026-0193.pdf ↔ CERT-2026-0191.pdf',
      similarity: 90,
      verdict: 'Near duplicate · renewal copy',
      tone: 'amber' as const,
    },
    {
      name: 'Northwind Supply Co. · INV-0847',
      match: 'INV-2026-0847.pdf ↔ INV-2026-0846.pdf',
      similarity: 87,
      verdict: 'Near duplicate · recurring invoice',
      tone: 'amber' as const,
    },
    {
      name: 'Northwind Supply Co. · FRM-0451',
      match: 'FRM-2026-0451.pdf ↔ RPT-2026-0118.pdf',
      similarity: 64,
      verdict: 'Cleared · below 85% threshold',
      tone: 'green' as const,
    },
    {
      name: 'Cobalt Industrial · INV-0842',
      match: 'INV-2026-0842.pdf ↔ INV-2026-0839.pdf',
      similarity: 58,
      verdict: 'Cleared · different vendor and PO',
      tone: 'green' as const,
    },
  ],
};

export const DOCUMENT_TYPE_ORDER: DocumentType[] = [
  'Invoice',
  'Certificate',
  'Form',
  'Report',
  'Other',
];

export function buildTypeDistribution(docs: DocumentItem[]): Array<{
  name: DocumentType;
  value: number;
  color: string;
}> {
  const colors: Record<DocumentType, string> = {
    Invoice: '#1f2937',
    Certificate: '#3b82f6',
    Form: '#f59e0b',
    Report: '#22c55e',
    Other: '#cbd5e1',
  };
  return DOCUMENT_TYPE_ORDER.map((type) => ({
    name: type,
    value: docs.filter((doc) => doc.type === type).length,
    color: colors[type],
  })).filter((item) => item.value > 0);
}

export function buildVerificationSummary(docs: DocumentItem[]) {
  const total = docs.length;
  const verified = docs.filter((doc) => doc.status === 'verified').length;
  const pendingReview = docs.filter((doc) => doc.status === 'pending_review').length;
  const failed = docs.filter((doc) => doc.status === 'failed').length;
  const processing = docs.filter((doc) => doc.status === 'processing').length;
  const completed = total - processing;
  const successRate = completed > 0 ? (verified / completed) * 100 : 0;
  return { total, verified, pendingReview, failed, processing, successRate };
}
