import type {
  DocumentItem,
  DocumentType,
  ExtractedField,
  ExtractionResult,
} from '../types';
import { formatMoney } from '../utils/format';

interface FieldDef {
  id: string;
  group: string;
  label: string;
}

export const EXTRACTION_FIELD_DEFS: Record<DocumentType, FieldDef[]> = {
  Invoice: [
    { id: 'invoice_number', group: 'Document details', label: 'Invoice number' },
    { id: 'issue_date', group: 'Document details', label: 'Issue date' },
    { id: 'due_date', group: 'Document details', label: 'Due date' },
    { id: 'vendor_name', group: 'Parties', label: 'Vendor name' },
    { id: 'vendor_tax_id', group: 'Parties', label: 'Vendor GSTIN' },
    { id: 'buyer_name', group: 'Parties', label: 'Billed to' },
    { id: 'subtotal', group: 'Amounts', label: 'Subtotal' },
    { id: 'tax_amount', group: 'Amounts', label: 'GST' },
    { id: 'total_amount', group: 'Amounts', label: 'Total due' },
  ],
  Certificate: [
    { id: 'certificate_number', group: 'Certificate details', label: 'Certificate number' },
    { id: 'issue_date', group: 'Certificate details', label: 'Issue date' },
    { id: 'expiry_date', group: 'Certificate details', label: 'Expiry date' },
    { id: 'status', group: 'Certificate details', label: 'Status' },
    { id: 'holder_name', group: 'Holder details', label: 'Certificate holder' },
    { id: 'registration_number', group: 'Holder details', label: 'Registration number' },
    { id: 'issuing_authority', group: 'Holder details', label: 'Issuing authority' },
    { id: 'jurisdiction', group: 'Holder details', label: 'Jurisdiction' },
  ],
  Form: [
    { id: 'form_number', group: 'Form details', label: 'Form number' },
    { id: 'form_type', group: 'Form details', label: 'Form type' },
    { id: 'submission_date', group: 'Form details', label: 'Submission date' },
    { id: 'reference_number', group: 'Form details', label: 'Reference number' },
    { id: 'applicant_name', group: 'Applicant details', label: 'Applicant name' },
    { id: 'tax_id', group: 'Applicant details', label: 'GSTIN' },
    { id: 'contact_email', group: 'Applicant details', label: 'Contact email' },
    { id: 'declared_value', group: 'Applicant details', label: 'Declared value' },
  ],
  Report: [
    { id: 'report_number', group: 'Report details', label: 'Report number' },
    { id: 'reporting_period', group: 'Report details', label: 'Reporting period' },
    { id: 'prepared_date', group: 'Report details', label: 'Prepared date' },
    { id: 'prepared_by', group: 'Report details', label: 'Prepared by' },
    { id: 'entity_name', group: 'Reporting entity', label: 'Entity name' },
    { id: 'tax_id', group: 'Reporting entity', label: 'GSTIN' },
    { id: 'total_value', group: 'Key figures', label: 'Total value' },
    { id: 'change_percent', group: 'Key figures', label: 'Period change' },
    { id: 'units', group: 'Key figures', label: 'Units' },
    { id: 'variance', group: 'Key figures', label: 'Variance' },
  ],
  Other: [
    { id: 'reference_number', group: 'Document details', label: 'Reference number' },
    { id: 'document_date', group: 'Document details', label: 'Document date' },
    { id: 'category', group: 'Document details', label: 'Category' },
    { id: 'department', group: 'Document details', label: 'Department' },
    { id: 'title', group: 'Summary', label: 'Title' },
    { id: 'owner', group: 'Summary', label: 'Document owner' },
    { id: 'total_value', group: 'Summary', label: 'Declared value' },
    { id: 'status', group: 'Summary', label: 'Record status' },
  ],
};

interface SpecialExtraction {
  values: Record<string, string>;
  suggestions?: Record<string, string>;
  flags?: string[];
}

const NORTHWIND_INVOICE_0847: Record<string, string> = {
  invoice_number: 'INV-2026-0847',
  issue_date: 'Dec 18, 2026',
  due_date: 'Jan 17, 2027',
  vendor_name: 'Northwind Supply Co.',
  vendor_tax_id: '27AABCN1234F1Z5',
  buyer_name: 'Summit Retail Group',
  subtotal: formatMoney(220000),
  tax_amount: formatMoney(25000),
  total_amount: formatMoney(245000),
};

const SPECIAL_EXTRACTION: Record<string, SpecialExtraction> = {
  'doc-0001': { values: NORTHWIND_INVOICE_0847 },
  'doc-0002': {
    values: {
      certificate_number: 'CERT-2026-0193',
      issue_date: 'Mar 02, 2026',
      expiry_date: 'Feb 28, 2027',
      status: 'Active',
      holder_name: 'Apex Compliance Limted',
      registration_number: 'REG-88421-UK',
      issuing_authority: 'International Compliance Board',
      jurisdiction: 'United Kingdom',
    },
    suggestions: { holder_name: 'Apex Compliance Ltd.' },
    flags: ['holder_name', 'expiry_date'],
  },
  'doc-0003': {
    values: {
      form_number: 'FRM-2026-0451',
      form_type: 'Vendor onboarding',
      submission_date: 'Dec 17, 2026',
      reference_number: 'PO-4582',
      applicant_name: 'Northwind Supply Co.',
      tax_id: '27AABCN1234F1Z5',
      contact_email: 'billing@northwind.example',
      declared_value: formatMoney(252000),
    },
    suggestions: { declared_value: formatMoney(245000) },
    flags: ['declared_value'],
  },
  'doc-0004': {
    values: {
      report_number: 'RPT-2026-0118',
      reporting_period: 'Oct 1 – Dec 18, 2026',
      prepared_date: 'Dec 19, 2026',
      prepared_by: 'Helix Research Group',
      entity_name: 'Northwind Supply Co.',
      tax_id: '27AABCN1234F1Z8',
      total_value: formatMoney(249500),
      change_percent: '+2.4%',
      units: 'INR',
      variance: '+1.8%',
    },
    suggestions: {
      tax_id: '27AABCN1234F1Z5',
      total_value: formatMoney(245000),
    },
    flags: ['tax_id', 'total_value', 'change_percent'],
  },
  'doc-0005': {
    values: {
      invoice_number: 'INV-2026-0846',
      issue_date: 'Dec 20, 2026',
      due_date: 'Jan 19, 2027',
      vendor_name: 'Northwind Supply Co.',
      vendor_tax_id: '27AABCN1234F1Z5',
      buyer_name: 'Summit Retail Group',
      subtotal: formatMoney(90000),
      tax_amount: formatMoney(16200),
      total_amount: formatMoney(106200),
    },
  },
  'doc-0006': {
    values: {
      certificate_number: 'CERT-2026-0191',
      issue_date: 'Mar 02, 2026',
      expiry_date: 'Mar 01, 2027',
      status: 'Active',
      holder_name: 'Apex Compliance Ltd.',
      registration_number: 'REG-88421-UK',
      issuing_authority: 'International Compliance Board',
      jurisdiction: 'United Kingdom',
    },
  },
  'doc-0008': {
    values: {
      report_number: 'RPT-2026-0115',
      reporting_period: 'Jul 1 – Sep 30, 2026',
      prepared_date: 'Oct 04, 2026',
      prepared_by: 'Helix Research Group',
      entity_name: 'Summit Retail Group',
      tax_id: '27AABCS5678K1Z2',
      total_value: formatMoney(1200000),
      change_percent: '+6.1%',
      units: 'INR',
      variance: '+2.2%',
    },
  },
  'doc-0009': {
    values: {
      invoice_number: 'INV-2026-0842',
      issue_date: 'Dec 19, 2026',
      due_date: 'Jan 18, 2027',
      vendor_name: 'Cobalt Industrial',
      vendor_tax_id: '27AABCC7788M1Z2',
      buyer_name: 'Summit Retail Group',
      subtotal: formatMoney(110000),
      tax_amount: formatMoney(19800),
      total_amount: formatMoney(129800),
    },
    suggestions: {
      vendor_tax_id: '27AABCC7788M1Z9',
      total_amount: formatMoney(131300),
    },
    flags: ['vendor_tax_id', 'total_amount'],
  },
  'doc-0011': {
    values: {
      invoice_number: 'INV-2026-0839',
      issue_date: 'Dec 16, 2026',
      due_date: 'Jan 15, 2027',
      vendor_name: 'Brightline Services',
      vendor_tax_id: '27AABCB2233D1Z6',
      buyer_name: 'Summit Retail Group',
      subtotal: formatMoney(150000),
      tax_amount: formatMoney(27000),
      total_amount: formatMoney(177000),
    },
  },
  'doc-0012': {
    values: {
      form_number: 'FRM-2026-0442',
      form_type: 'Change request',
      submission_date: 'Dec 15, 2026',
      reference_number: 'PO-4510',
      applicant_name: 'Meridian Logistics',
      tax_id: '27AABCM4455L1Z3',
      contact_email: 'ops@meridian.example',
      declared_value: formatMoney(58000),
    },
  },
};

const RISK_FIELDS: Record<DocumentType, string[]> = {
  Invoice: ['vendor_tax_id', 'total_amount'],
  Certificate: ['holder_name', 'expiry_date'],
  Form: ['tax_id', 'declared_value'],
  Report: ['tax_id', 'total_value'],
  Other: ['category', 'total_value'],
};

function hashCode(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

function formatExtractionDate(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  }).format(date);
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function splitTotal(total: number): { subtotal: string; tax: string; total: string } {
  const roundedTotal = Math.round(total * 100) / 100;
  const taxValue = Math.round((roundedTotal - roundedTotal / 1.18) * 100) / 100;
  const subtotalValue = Math.round((roundedTotal - taxValue) * 100) / 100;
  return {
    subtotal: formatMoney(subtotalValue),
    tax: formatMoney(taxValue),
    total: formatMoney(roundedTotal),
  };
}

function makeTaxId(hash: number): string {
  const states = ['27', '29', '33', '07', '36'];
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const state = states[hash % states.length];
  const third = letters[hash % letters.length];
  const fourth = letters[(hash >>> 4) % letters.length];
  const digits = String(1000 + (hash % 9000));
  const checksum = String(1 + (hash % 9));
  return `${state}AABC${third}${digits}${fourth}1Z${checksum}`;
}

function baseValues(doc: DocumentItem, hash: number): Record<string, string> {
  const uploaded = new Date(doc.uploadedAt);
  const number = doc.documentNumber ?? doc.name.replace(/\.[^/.]+$/, '');
  const vendor = doc.vendor ?? 'Unassigned vendor';
  const amount = doc.amount ?? 12_500 + (hash % 4_500_000) / 100;
  const money = splitTotal(amount);
  const taxId = makeTaxId(hash);
  const emailDomain = vendor
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 12) || 'vendor';
  const quarter = Math.floor(uploaded.getMonth() / 3) + 1;

  switch (doc.type) {
    case 'Invoice':
      return {
        invoice_number: number,
        issue_date: formatExtractionDate(addDays(uploaded, -2)),
        due_date: formatExtractionDate(addDays(uploaded, 28)),
        vendor_name: vendor,
        vendor_tax_id: taxId,
        buyer_name: 'Summit Retail Group',
        subtotal: money.subtotal,
        tax_amount: money.tax,
        total_amount: money.total,
      };
    case 'Certificate':
      return {
        certificate_number: number,
        issue_date: formatExtractionDate(addDays(uploaded, -210)),
        expiry_date: formatExtractionDate(addDays(uploaded, 110)),
        status: 'Active',
        holder_name: vendor,
        registration_number: `REG-${hash % 89999}-${['US', 'UK', 'DE'][hash % 3]}`,
        issuing_authority: 'International Compliance Board',
        jurisdiction: ['United States', 'United Kingdom', 'Germany'][hash % 3],
      };
    case 'Form':
      return {
        form_number: number,
        form_type: ['Vendor onboarding', 'Change request', 'Compliance attestation', 'Direct debit mandate'][
          hash % 4
        ],
        submission_date: formatExtractionDate(addDays(uploaded, -1)),
        reference_number: `PO-${4000 + (hash % 5900)}`,
        applicant_name: vendor,
        tax_id: taxId,
        contact_email: `billing@${emailDomain}.example`,
        declared_value: money.total,
      };
    case 'Report':
      return {
        report_number: number,
        reporting_period: `Q${quarter} ${uploaded.getFullYear()} · 13-week period`,
        prepared_date: formatExtractionDate(addDays(uploaded, -1)),
        prepared_by: hash % 2 === 0 ? 'Helix Research Group' : 'Internal Audit',
        entity_name: vendor,
        tax_id: taxId,
        total_value: money.total,
        change_percent: `${hash % 3 === 0 ? '-' : '+'}${(1 + (hash % 80) / 10).toFixed(1)}%`,
        units: 'INR',
        variance: `+${(0.4 + (hash % 32) / 10).toFixed(1)}%`,
      };
    case 'Other':
    default:
      return {
        reference_number: `REF-${7000 + (hash % 2900)}`,
        document_date: formatExtractionDate(addDays(uploaded, -3)),
        category: ['Correspondence', 'Insurance schedule', 'Board minutes', 'Supplier statement'][
          hash % 4
        ],
        department: ['Operations', 'Finance', 'Compliance', 'Procurement'][hash % 4],
        title: 'Supporting document record',
        owner: ['Deadpool', 'Priya Shah', 'Daniel Chen'][hash % 3],
        total_value: money.total,
        status: hash % 4 === 0 ? 'Superseded' : 'Current',
      };
  }
}

function corruptValue(fieldId: string, value: string, hash: number): string {
  if (fieldId === 'vendor_tax_id' || fieldId === 'tax_id') {
    const last = Number(value.slice(-1));
    return `${value.slice(0, -1)}${(Number.isNaN(last) ? 0 : (last + 3) % 10)}`;
  }
  if (fieldId === 'total_amount' || fieldId === 'declared_value' || fieldId === 'total_value') {
    const numeric = Number(value.replace(/[^0-9.-]+/g, ''));
    if (Number.isFinite(numeric)) {
      const drift = 90 + (hash % 220) + 0.25;
      return formatMoney(numeric + drift);
    }
  }
  if (fieldId === 'reference_number') {
    const digits = value.replace(/\D/g, '');
    const numeric = Number(digits);
    if (Number.isFinite(numeric) && digits.length > 0) {
      return `PO-${numeric + 100}`;
    }
  }
  return value;
}

function noteFor(fieldId: string, hasSuggestion: boolean): string {
  if (hasSuggestion) {
    if (fieldId === 'vendor_tax_id' || fieldId === 'tax_id') {
      return 'GSTIN does not match the vendor master record.';
    }
    if (fieldId === 'total_amount' || fieldId === 'declared_value' || fieldId === 'total_value') {
      return 'Amount does not reconcile with line items and tax.';
    }
    if (fieldId === 'holder_name') {
      return 'Holder name differs from the registry record.';
    }
    if (fieldId === 'reference_number') {
      return 'Reference number differs from the linked purchase order.';
    }
    return 'Value does not match the reference record.';
  }
  if (fieldId === 'expiry_date') {
    return 'Expiry year is close to the renewal window. Confirm on the source page.';
  }
  if (fieldId === 'change_percent') {
    return 'Percentage does not match the recalculated period change.';
  }
  return 'Low OCR confidence. Confirm this value against the source page.';
}

function pickGenericFlags(doc: DocumentItem, hash: number): string[] {
  if (doc.status !== 'pending_review' && doc.status !== 'failed') return [];
  const risk = RISK_FIELDS[doc.type];
  if (doc.status === 'pending_review') {
    return hash % 3 === 0 ? [risk[0]] : risk;
  }
  return [risk[0], risk[1]];
}

function buildFields(doc: DocumentItem): ExtractedField[] {
  const defs = EXTRACTION_FIELD_DEFS[doc.type];
  const hash = hashCode(doc.id);
  const special = SPECIAL_EXTRACTION[doc.id];
  const values = { ...baseValues(doc, hash), ...(special?.values ?? {}) };
  const suggestions = special?.suggestions ?? {};
  const flagIds = special?.flags ?? pickGenericFlags(doc, hash);
  const isPending = doc.status === 'processing';

  return defs.map((def, index) => {
    let value = values[def.id] ?? '—';
    let confidence = 94.8 + ((hash + index * 17) % 48) / 10;
    let status: ExtractedField['status'] = 'validated';
    let suggestedValue: string | undefined;
    let note: string | undefined;

    if (isPending) {
      status = 'pending';
      confidence = 0;
    } else if (flagIds.includes(def.id)) {
      if (suggestions[def.id]) {
        suggestedValue = suggestions[def.id];
        status = 'error';
        confidence = 80 + ((hash + index * 5) % 85) / 10;
        note = noteFor(def.id, true);
      } else if (doc.status === 'failed') {
        const corrected = corruptValue(def.id, value, hash + index);
        if (corrected !== value) {
          value = corrected;
          suggestedValue = values[def.id];
        }
        status = 'error';
        confidence = 56 + ((hash + index * 7) % 150) / 10;
        note = 'Extraction failed validation. Manual verification is required.';
      } else {
        const corrected = corruptValue(def.id, value, hash + index);
        if (corrected !== value) {
          value = corrected;
          suggestedValue = values[def.id];
          status = 'error';
          confidence = 80.5 + ((hash + index * 5) % 75) / 10;
          note = noteFor(def.id, true);
        } else {
          status = 'warning';
          confidence = 76 + ((hash + index * 3) % 95) / 10;
          note = noteFor(def.id, false);
        }
      }
    } else if (doc.status === 'failed' && index === 0) {
      status = 'error';
      confidence = 58 + (hash % 90) / 10;
      note = 'Document-level validation failed. Check source quality.';
    }

    return {
      id: def.id,
      group: def.group,
      label: def.label,
      value,
      confidence: Math.round(Math.min(99.8, confidence) * 10) / 10,
      status,
      regionId: `R-${String(index + 1).padStart(2, '0')}`,
      suggestedValue,
      note,
    };
  });
}

export function buildExtraction(doc: DocumentItem): ExtractionResult {
  const fields = buildFields(doc);
  const groupNames = fields.reduce<string[]>((names, field) => {
    if (!names.includes(field.group)) names.push(field.group);
    return names;
  }, []);
  const groups = groupNames.map((name) => ({
    name,
    fields: fields.filter((field) => field.group === name),
  }));
  const flaggedCount = fields.filter(
    (field) => field.status === 'warning' || field.status === 'error' || field.status === 'missing',
  ).length;
  const readyFields = fields.filter((field) => field.status !== 'pending');
  const averageConfidence =
    readyFields.length > 0
      ? readyFields.reduce((sum, field) => sum + field.confidence, 0) / readyFields.length
      : 0;

  return {
    ready: doc.status !== 'processing',
    fields,
    groups,
    flaggedCount,
    averageConfidence: Math.round(averageConfidence * 10) / 10,
  };
}
