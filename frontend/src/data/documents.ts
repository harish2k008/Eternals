import type {
  ActivityEvent,
  DocumentItem,
  DocumentType,
  ProcessingStatus,
  SourceChannel,
  VerificationStatus,
} from '../types';
import { formatMoney, stripExtension } from '../utils/format';

export const DOCUMENT_TYPE_META: Array<{
  type: DocumentType;
  label: string;
  description: string;
}> = [
  { type: 'Invoice', label: 'Invoices', description: 'Bills, credit notes and payment requests' },
  {
    type: 'Certificate',
    label: 'Certificates',
    description: 'Compliance, insurance and registration records',
  },
  { type: 'Form', label: 'Forms', description: 'Applications, onboarding and declarations' },
  { type: 'Report', label: 'Reports', description: 'Statements, audits and performance summaries' },
  { type: 'Other', label: 'Other documents', description: 'Supporting files and correspondence' },
];

export const VENDORS = [
  'Northwind Supply Co.',
  'Apex Compliance Ltd.',
  'Meridian Logistics',
  'Helix Research Group',
  'Brightline Services',
  'Cobalt Industrial',
  'Summit Retail Group',
  'Harbor Point Energy',
  'Vertex Cloud Systems',
  'Lumen Medical Supply',
  'Orchard & Finch LLP',
  'Atlas Freight Partners',
  'Beacon Property Group',
  'Crestline Manufacturing',
  'Juniper Data Labs',
  'Silvergate Financial',
];

export const TEAM_MEMBERS = [
  'Deadpool',
  'Priya Shah',
  'Daniel Chen',
  'Sofia Alvarez',
  'Marcus Reid',
];

export const MILESTONE_COUNTS: Record<ProcessingStatus, number> = {
  verified: 14,
  pending_review: 4,
  failed: 2,
  processing: 0,
};

export const TOTAL_DOCUMENTS = 20;

const SPECIALS: Array<{
  id: string;
  name: string;
  type: DocumentType;
  minutesAgo: number;
  sizeBytes: number;
  pages: number;
  status: ProcessingStatus;
  verification: VerificationStatus;
  confidence: number;
  source: SourceChannel;
  uploadedBy: string;
  vendor: string;
  amount?: number;
}> = [
  {
    id: 'doc-0001',
    name: 'INV-2026-0847.pdf',
    type: 'Invoice',
    minutesAgo: 38,
    sizeBytes: 2_516_582,
    pages: 2,
    status: 'verified',
    verification: 'passed',
    confidence: 98.7,
    source: 'Web upload',
    uploadedBy: 'Deadpool',
    vendor: 'Northwind Supply Co.',
    amount: 245000,
  },
  {
    id: 'doc-0002',
    name: 'CERT-2026-0193.pdf',
    type: 'Certificate',
    minutesAgo: 132,
    sizeBytes: 1_153_434,
    pages: 2,
    status: 'pending_review',
    verification: 'flagged',
    confidence: 84.2,
    source: 'Email intake',
    uploadedBy: 'Priya Shah',
    vendor: 'Apex Compliance Ltd.',
  },
  {
    id: 'doc-0003',
    name: 'FRM-2026-0451.pdf',
    type: 'Form',
    minutesAgo: 215,
    sizeBytes: 655_360,
    pages: 3,
    status: 'pending_review',
    verification: 'mismatch',
    confidence: 86.4,
    source: 'Web upload',
    uploadedBy: 'Daniel Chen',
    vendor: 'Northwind Supply Co.',
    amount: 252000,
  },
  {
    id: 'doc-0004',
    name: 'RPT-2026-0118.pdf',
    type: 'Report',
    minutesAgo: 305,
    sizeBytes: 3_984_588,
    pages: 4,
    status: 'pending_review',
    verification: 'mismatch',
    confidence: 88.1,
    source: 'Email intake',
    uploadedBy: 'Sofia Alvarez',
    vendor: 'Northwind Supply Co.',
    amount: 249500,
  },
  {
    id: 'doc-0005',
    name: 'INV-2026-0846.pdf',
    type: 'Invoice',
    minutesAgo: 486,
    sizeBytes: 1_992_294,
    pages: 2,
    status: 'verified',
    verification: 'passed',
    confidence: 97.9,
    source: 'API upload',
    uploadedBy: 'Deadpool',
    vendor: 'Northwind Supply Co.',
    amount: 106200,
  },
  {
    id: 'doc-0006',
    name: 'CERT-2026-0191.pdf',
    type: 'Certificate',
    minutesAgo: 665,
    sizeBytes: 1_003_520,
    pages: 2,
    status: 'verified',
    verification: 'passed',
    confidence: 97.2,
    source: 'Email intake',
    uploadedBy: 'Priya Shah',
    vendor: 'Apex Compliance Ltd.',
  },
  {
    id: 'doc-0007',
    name: 'FRM-2026-0448.pdf',
    type: 'Form',
    minutesAgo: 1_530,
    sizeBytes: 524_288,
    pages: 2,
    status: 'failed',
    verification: 'failed',
    confidence: 66.8,
    source: 'Scanner',
    uploadedBy: 'Marcus Reid',
    vendor: 'Meridian Logistics',
  },
  {
    id: 'doc-0008',
    name: 'RPT-2026-0115.pdf',
    type: 'Report',
    minutesAgo: 1_745,
    sizeBytes: 4_404_019,
    pages: 6,
    status: 'verified',
    verification: 'passed',
    confidence: 98.1,
    source: 'API upload',
    uploadedBy: 'Sofia Alvarez',
    vendor: 'Summit Retail Group',
    amount: 1200000,
  },
  {
    id: 'doc-0009',
    name: 'INV-2026-0842.pdf',
    type: 'Invoice',
    minutesAgo: 2_900,
    sizeBytes: 2_936_013,
    pages: 3,
    status: 'pending_review',
    verification: 'flagged',
    confidence: 81.7,
    source: 'Web upload',
    uploadedBy: 'Daniel Chen',
    vendor: 'Cobalt Industrial',
    amount: 129800,
  },
  {
    id: 'doc-0010',
    name: 'MS-2026-0097.pdf',
    type: 'Other',
    minutesAgo: 3_220,
    sizeBytes: 5_872_026,
    pages: 8,
    status: 'failed',
    verification: 'failed',
    confidence: 68.4,
    source: 'Web upload',
    uploadedBy: 'Deadpool',
    vendor: 'Harbor Point Energy',
  },
  {
    id: 'doc-0011',
    name: 'INV-2026-0839.pdf',
    type: 'Invoice',
    minutesAgo: 3_560,
    sizeBytes: 1_363_148,
    pages: 1,
    status: 'verified',
    verification: 'passed',
    confidence: 99.1,
    source: 'API upload',
    uploadedBy: 'Deadpool',
    vendor: 'Brightline Services',
    amount: 177000,
  },
  {
    id: 'doc-0012',
    name: 'FRM-2026-0442.pdf',
    type: 'Form',
    minutesAgo: 3_780,
    sizeBytes: 498_688,
    pages: 2,
    status: 'verified',
    verification: 'passed',
    confidence: 96.8,
    source: 'Scanner',
    uploadedBy: 'Marcus Reid',
    vendor: 'Meridian Logistics',
  },
];

function mulberry32(seed: number): () => number {
  let value = seed;
  return () => {
    value |= 0;
    value = (value + 0x6d2b79f5) | 0;
    let next = Math.imul(value ^ (value >>> 15), 1 | value);
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function repeat<T>(value: T, count: number): T[] {
  return Array.from({ length: count }, () => value);
}

function formatDocNumber(year: number, value: number): string {
  return `${year}-${String(value).padStart(4, '0')}`;
}

export function buildInitialDocuments(now = Date.now()): DocumentItem[] {
  const random = mulberry32(20261221);
  const year = new Date(now).getFullYear();
  const specials: DocumentItem[] = SPECIALS.map((item) => ({
    id: item.id,
    name: item.name,
    type: item.type,
    uploadedAt: new Date(now - item.minutesAgo * 60_000).toISOString(),
    sizeBytes: item.sizeBytes,
    pages: item.pages,
    status: item.status,
    verification: item.verification,
    confidence: item.confidence,
    source: item.source,
    uploadedBy: item.uploadedBy,
    vendor: item.vendor,
    documentNumber: stripExtension(item.name),
    amount: item.amount,
  }));

  const specialStatusCounts = specials.reduce<Record<ProcessingStatus, number>>(
    (acc, doc) => {
      acc[doc.status] += 1;
      return acc;
    },
    { verified: 0, pending_review: 0, failed: 0, processing: 0 },
  );

  const remainingStatuses: ProcessingStatus[] = shuffle(
    [
      ...repeat<ProcessingStatus>('verified', MILESTONE_COUNTS.verified - specialStatusCounts.verified),
      ...repeat<ProcessingStatus>(
        'pending_review',
        MILESTONE_COUNTS.pending_review - specialStatusCounts.pending_review,
      ),
      ...repeat<ProcessingStatus>('failed', MILESTONE_COUNTS.failed - specialStatusCounts.failed),
      ...repeat<ProcessingStatus>(
        'processing',
        MILESTONE_COUNTS.processing - specialStatusCounts.processing,
      ),
    ],
    random,
  );

  const specialTypeCounts = specials.reduce<Record<DocumentType, number>>(
    (acc, doc) => {
      acc[doc.type] += 1;
      return acc;
    },
    { Invoice: 0, Certificate: 0, Form: 0, Report: 0, Other: 0 },
  );

  const typeTargets: Record<DocumentType, number> = {
    Invoice: 7 - specialTypeCounts.Invoice,
    Form: 4 - specialTypeCounts.Form,
    Certificate: 4 - specialTypeCounts.Certificate,
    Report: 3 - specialTypeCounts.Report,
    Other: 2 - specialTypeCounts.Other,
  };

  const remainingTypes: DocumentType[] = shuffle(
    [
      ...repeat<DocumentType>('Invoice', typeTargets.Invoice),
      ...repeat<DocumentType>('Form', typeTargets.Form),
      ...repeat<DocumentType>('Certificate', typeTargets.Certificate),
      ...repeat<DocumentType>('Report', typeTargets.Report),
      ...repeat<DocumentType>('Other', typeTargets.Other),
    ],
    random,
  );

  const counters: Record<DocumentType, number> = {
    Invoice: 2240,
    Certificate: 1210,
    Form: 1420,
    Report: 1520,
    Other: 1320,
  };
  const prefixes: Record<DocumentType, string> = {
    Invoice: 'INV',
    Certificate: 'CERT',
    Form: 'FRM',
    Report: 'RPT',
    Other: 'MS',
  };
  const channels: SourceChannel[] = ['Web upload', 'Web upload', 'Email intake', 'API upload', 'Scanner'];
  const minimumAgeMs = 4_200 * 60_000;
  const maximumAgeMs = 90 * 24 * 60 * 60_000;

  const generated: DocumentItem[] = remainingStatuses.map((status, index) => {
    const type = remainingTypes[index];
    const vendor = VENDORS[Math.floor(random() * VENDORS.length)];
    const uploadedBy = TEAM_MEMBERS[Math.floor(random() * TEAM_MEMBERS.length)];
    const source = channels[Math.floor(random() * channels.length)];
    const ageMs = minimumAgeMs + random() * (maximumAgeMs - minimumAgeMs);
    const sizeBytes = Math.round((180_000 + random() * 8_300_000) / 1024) * 1024;
    const pages = 1 + Math.floor(random() * 10);
    const number = prefixes[type] + '-' + formatDocNumber(year, counters[type]);
    counters[type] -= 1;
    const suffix = type === 'Other' ? '.pdf' : random() > 0.94 ? (random() > 0.5 ? '.png' : '.jpg') : '.pdf';
    const confidence =
      status === 'verified'
        ? 94.5 + random() * 5.3
        : status === 'pending_review'
          ? 79.5 + random() * 12.5
          : status === 'failed'
            ? 62 + random() * 17
            : 0;
    const verification: VerificationStatus =
      status === 'verified'
        ? 'passed'
        : status === 'pending_review'
          ? random() > 0.55
            ? 'mismatch'
            : 'flagged'
          : status === 'failed'
            ? 'failed'
            : 'pending';
    const amount =
      type === 'Invoice' || type === 'Report'
        ? Math.round((12_000 + random() * 880_000) * 100) / 100
        : undefined;

    return {
      id: `doc-${String(13 + index).padStart(4, '0')}`,
      name: `${number}${suffix}`,
      type,
      uploadedAt: new Date(now - ageMs).toISOString(),
      sizeBytes,
      pages,
      status,
      verification,
      confidence: Math.round(confidence * 10) / 10,
      source,
      uploadedBy,
      vendor,
      documentNumber: number,
      amount,
    };
  });

  return [...specials, ...generated];
}

export function buildInitialActivities(now = Date.now()): ActivityEvent[] {
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  return [
    {
      id: 'evt-001',
      kind: 'review',
      title: 'Human review required',
      detail: 'GSTIN and report total did not reconcile with the invoice.',
      documentId: 'doc-0004',
      documentName: 'RPT-2026-0118.pdf',
      timestamp: at(6),
    },
    {
      id: 'evt-002',
      kind: 'ocr',
      title: 'OCR completed',
      detail: '2 pages recognised · 98.4% character confidence.',
      documentId: 'doc-0002',
      documentName: 'CERT-2026-0193.pdf',
      timestamp: at(14),
    },
    {
      id: 'evt-003',
      kind: 'duplicate',
      title: 'Duplicate detected',
      detail: '87% match with INV-2026-0847.pdf · cleared as recurring invoice.',
      documentId: 'doc-0005',
      documentName: 'INV-2026-0846.pdf',
      timestamp: at(26),
    },
    {
      id: 'evt-004',
      kind: 'validation',
      title: 'Validation completed',
      detail: '9 of 9 fields passed format, checksum and policy checks.',
      documentId: 'doc-0001',
      documentName: 'INV-2026-0847.pdf',
      timestamp: at(38),
    },
    {
      id: 'evt-005',
      kind: 'extraction',
      title: 'Data extraction completed',
      detail: '9 structured fields extracted with 97.4% average confidence.',
      documentId: 'doc-0001',
      documentName: 'INV-2026-0847.pdf',
      timestamp: at(42),
    },
    {
      id: 'evt-006',
      kind: 'upload',
      title: 'Document uploaded',
      detail: 'Received through web upload · 2.4 MB · PDF.',
      documentId: 'doc-0001',
      documentName: 'INV-2026-0847.pdf',
      timestamp: at(45),
    },
  ];
}

export const formatDocumentAmount = (amount?: number): string =>
  amount === undefined ? '—' : formatMoney(amount);
