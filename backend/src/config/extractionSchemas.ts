export type FieldType =
  | 'string'
  | 'date'
  | 'number'
  | 'currency'
  | 'percent'
  | 'tax_id'
  | 'email';

export interface FieldDefinition {
  key: string;
  label: string;
  group: string;
  type: FieldType;
  description: string;
  required: boolean;
}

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
export type DocumentTypeName = (typeof DOCUMENT_TYPES)[number];

export const EXTRACTION_SCHEMAS: Record<DocumentTypeName, FieldDefinition[]> = {
  Invoice: [
    { key: 'invoice_number', label: 'Invoice number', group: 'Document details', type: 'string', description: 'Unique invoice identifier printed on the document.', required: true },
    { key: 'issue_date', label: 'Invoice date', group: 'Document details', type: 'date', description: 'Date the invoice was issued.', required: true },
    { key: 'due_date', label: 'Due date', group: 'Document details', type: 'date', description: 'Payment due date.', required: false },
    { key: 'payment_terms', label: 'Payment terms', group: 'Document details', type: 'string', description: 'Payment terms such as Net 30 or Due on receipt.', required: false },
    { key: 'vendor_name', label: 'Vendor name', group: 'Parties', type: 'string', description: 'Name of the seller or supplier.', required: true },
    { key: 'vendor_tax_id', label: 'Vendor tax ID / GSTIN', group: 'Parties', type: 'tax_id', description: 'Tax registration number (GSTIN/VAT/EIN) of the seller.', required: false },
    { key: 'buyer_name', label: 'Customer / Billed to', group: 'Parties', type: 'string', description: 'Name of the buyer or customer.', required: true },
    { key: 'currency', label: 'Currency', group: 'Amounts', type: 'string', description: 'Currency code or symbol (for example INR, USD, EUR).', required: false },
    { key: 'quantity', label: 'Quantity', group: 'Amounts', type: 'number', description: 'Item quantity when shown as a single summary value.', required: false },
    { key: 'unit_price', label: 'Unit price', group: 'Amounts', type: 'currency', description: 'Price per unit when shown as a single summary value.', required: false },
    { key: 'discount', label: 'Discount', group: 'Amounts', type: 'currency', description: 'Total discount amount deducted on the invoice, if any.', required: false },
    { key: 'subtotal', label: 'Subtotal', group: 'Amounts', type: 'currency', description: 'Total before tax and discount.', required: false },
    { key: 'tax_percent', label: 'Tax percentage', group: 'Amounts', type: 'percent', description: 'Applicable tax rate percentage (for example 18% GST).', required: false },
    { key: 'tax_amount', label: 'Tax amount', group: 'Amounts', type: 'currency', description: 'Total tax amount (GST/VAT/Sales tax).', required: false },
    { key: 'total_amount', label: 'Grand total', group: 'Amounts', type: 'currency', description: 'Grand total payable.', required: true },
  ],
  Receipt: [
    { key: 'receipt_number', label: 'Receipt number', group: 'Receipt details', type: 'string', description: 'Receipt or transaction identifier.', required: false },
    { key: 'issue_date', label: 'Receipt date', group: 'Receipt details', type: 'date', description: 'Date of payment.', required: true },
    { key: 'payment_method', label: 'Payment method', group: 'Receipt details', type: 'string', description: 'Method used such as Card, Cash, UPI or Bank Transfer.', required: false },
    { key: 'vendor_name', label: 'Merchant / Seller', group: 'Parties', type: 'string', description: 'Business issuing the receipt.', required: true },
    { key: 'payer_name', label: 'Paid by', group: 'Parties', type: 'string', description: 'Name of the payer if shown.', required: false },
    { key: 'currency', label: 'Currency', group: 'Amounts', type: 'string', description: 'Currency code or symbol.', required: false },
    { key: 'tax_amount', label: 'Tax amount', group: 'Amounts', type: 'currency', description: 'Tax included on the receipt.', required: false },
    { key: 'total_amount', label: 'Amount paid', group: 'Amounts', type: 'currency', description: 'Total amount paid.', required: true },
  ],
  Certificate: [
    { key: 'certificate_title', label: 'Certificate title', group: 'Certificate details', type: 'string', description: 'Title or type of certificate (for example Certificate of Completion).', required: false },
    { key: 'certificate_number', label: 'Certificate number', group: 'Certificate details', type: 'string', description: 'Certificate identifier or credential ID.', required: true },
    { key: 'issue_date', label: 'Issue date', group: 'Certificate details', type: 'date', description: 'Date the certificate was issued.', required: true },
    { key: 'expiry_date', label: 'Expiry date', group: 'Certificate details', type: 'date', description: 'Date the certificate expires, if applicable.', required: false },
    { key: 'status', label: 'Status', group: 'Certificate details', type: 'string', description: 'Current certificate status (Active, Valid, Expired, Suspended).', required: false },
    { key: 'holder_name', label: 'Recipient / Holder', group: 'Holder & Qualification', type: 'string', description: 'Name of the recipient or certificate holder.', required: true },
    { key: 'qualification', label: 'Qualification / Course', group: 'Holder & Qualification', type: 'string', description: 'Course, program, certification, or compliance standard achieved.', required: false },
    { key: 'registration_number', label: 'Registration number', group: 'Holder & Qualification', type: 'string', description: 'Registration or license number, if stated.', required: false },
    { key: 'issuing_authority', label: 'Issuing organization', group: 'Issuer & Verification', type: 'string', description: 'Organisation or authority that issued the certificate.', required: false },
    { key: 'jurisdiction', label: 'Jurisdiction', group: 'Issuer & Verification', type: 'string', description: 'Country or region of issue or registration.', required: false },
    { key: 'verification_details', label: 'Verification details', group: 'Issuer & Verification', type: 'string', description: 'Verification URL, QR code reference, signatory, or seal details.', required: false },
  ],
  'Identity Document': [
    { key: 'document_number', label: 'Document / ID number', group: 'Identity details', type: 'string', description: 'Unique ID, passport, or license number.', required: true },
    { key: 'id_type', label: 'ID type', group: 'Identity details', type: 'string', description: 'Type of ID (Passport, Driver License, National ID, etc.).', required: false },
    { key: 'holder_name', label: 'Full name', group: 'Personal details', type: 'string', description: 'Full legal name of the holder.', required: true },
    { key: 'date_of_birth', label: 'Date of birth', group: 'Personal details', type: 'date', description: 'Holder date of birth.', required: false },
    { key: 'nationality', label: 'Nationality', group: 'Personal details', type: 'string', description: 'Nationality or country.', required: false },
    { key: 'issuing_authority', label: 'Issuing authority', group: 'Validity', type: 'string', description: 'Government or agency that issued the ID.', required: false },
    { key: 'issue_date', label: 'Issue date', group: 'Validity', type: 'date', description: 'Date of issue.', required: false },
    { key: 'expiry_date', label: 'Expiry date', group: 'Validity', type: 'date', description: 'Date of expiry.', required: false },
  ],
  Contract: [
    { key: 'contract_title', label: 'Agreement title', group: 'Contract details', type: 'string', description: 'Title of the contract or agreement.', required: true },
    { key: 'reference_number', label: 'Contract number', group: 'Contract details', type: 'string', description: 'Contract or agreement reference number.', required: false },
    { key: 'effective_date', label: 'Effective date', group: 'Contract details', type: 'date', description: 'Date the agreement takes effect.', required: false },
    { key: 'expiry_date', label: 'End / Renewal date', group: 'Contract details', type: 'date', description: 'Expiration or renewal date.', required: false },
    { key: 'parties', label: 'Contracting parties', group: 'Parties', type: 'string', description: 'Names of the parties entering the agreement.', required: true },
    { key: 'governing_law', label: 'Governing law', group: 'Terms', type: 'string', description: 'Jurisdiction or governing law.', required: false },
    { key: 'payment_terms', label: 'Payment terms', group: 'Terms', type: 'string', description: 'Key payment terms if stated.', required: false },
    { key: 'total_value', label: 'Contract value', group: 'Terms', type: 'currency', description: 'Total contract value if stated.', required: false },
  ],
  'Purchase Order': [
    { key: 'po_number', label: 'PO number', group: 'Order details', type: 'string', description: 'Purchase order number.', required: true },
    { key: 'issue_date', label: 'Order date', group: 'Order details', type: 'date', description: 'Date the PO was issued.', required: true },
    { key: 'delivery_date', label: 'Delivery date', group: 'Order details', type: 'date', description: 'Requested delivery date.', required: false },
    { key: 'buyer_name', label: 'Buyer / Issuing company', group: 'Parties', type: 'string', description: 'Company placing the order.', required: true },
    { key: 'vendor_name', label: 'Vendor / Supplier', group: 'Parties', type: 'string', description: 'Supplier fulfilling the order.', required: true },
    { key: 'payment_terms', label: 'Payment terms', group: 'Amounts', type: 'string', description: 'Payment terms agreed for the order.', required: false },
    { key: 'currency', label: 'Currency', group: 'Amounts', type: 'string', description: 'Currency code or symbol.', required: false },
    { key: 'total_amount', label: 'Total amount', group: 'Amounts', type: 'currency', description: 'Total order value.', required: true },
  ],
  'Bank Statement': [
    { key: 'account_holder', label: 'Account holder', group: 'Account details', type: 'string', description: 'Name on the bank account.', required: true },
    { key: 'bank_name', label: 'Bank name', group: 'Account details', type: 'string', description: 'Financial institution issuing the statement.', required: true },
    { key: 'account_number', label: 'Account number', group: 'Account details', type: 'string', description: 'Account number (preserve masking if masked).', required: false },
    { key: 'statement_period', label: 'Statement period', group: 'Account details', type: 'string', description: 'Date range covered by the statement.', required: false },
    { key: 'currency', label: 'Currency', group: 'Balances', type: 'string', description: 'Account currency.', required: false },
    { key: 'opening_balance', label: 'Opening balance', group: 'Balances', type: 'currency', description: 'Balance at start of period.', required: false },
    { key: 'closing_balance', label: 'Closing balance', group: 'Balances', type: 'currency', description: 'Balance at end of period.', required: true },
    { key: 'total_debits', label: 'Total debits', group: 'Balances', type: 'currency', description: 'Sum of withdrawals/debits.', required: false },
  ],
  'Resume / CV': [
    { key: 'candidate_name', label: 'Candidate name', group: 'Profile', type: 'string', description: 'Full name of the candidate.', required: true },
    { key: 'contact_email', label: 'Email', group: 'Profile', type: 'email', description: 'Email address.', required: false },
    { key: 'phone', label: 'Phone', group: 'Profile', type: 'string', description: 'Contact phone number.', required: false },
    { key: 'location', label: 'Location', group: 'Profile', type: 'string', description: 'City or region.', required: false },
    { key: 'current_title', label: 'Current / Target role', group: 'Experience', type: 'string', description: 'Most recent job title or headline role.', required: false },
    { key: 'education', label: 'Education', group: 'Experience', type: 'string', description: 'Highest degree and institution.', required: false },
    { key: 'skills', label: 'Key skills', group: 'Experience', type: 'string', description: 'Comma-separated key technical or domain skills.', required: false },
    { key: 'years_experience', label: 'Years of experience', group: 'Experience', type: 'string', description: 'Stated years of experience, if explicit.', required: false },
  ],
  Form: [
    { key: 'form_number', label: 'Form number', group: 'Form details', type: 'string', description: 'Form identifier.', required: true },
    { key: 'form_type', label: 'Form type', group: 'Form details', type: 'string', description: 'Type or title of the form.', required: false },
    { key: 'submission_date', label: 'Submission date', group: 'Form details', type: 'date', description: 'Date the form was submitted or signed.', required: false },
    { key: 'reference_number', label: 'Reference number', group: 'Form details', type: 'string', description: 'Purchase order or reference number.', required: false },
    { key: 'applicant_name', label: 'Applicant name', group: 'Applicant details', type: 'string', description: 'Name of the applicant organisation or person.', required: true },
    { key: 'tax_id', label: 'GSTIN', group: 'Applicant details', type: 'tax_id', description: 'Tax registration number of the applicant.', required: false },
    { key: 'contact_email', label: 'Contact email', group: 'Applicant details', type: 'email', description: 'Contact email address.', required: false },
    { key: 'declared_value', label: 'Declared value', group: 'Applicant details', type: 'currency', description: 'Monetary value declared on the form.', required: false },
  ],
  Report: [
    { key: 'report_number', label: 'Report number', group: 'Report details', type: 'string', description: 'Report identifier.', required: true },
    { key: 'reporting_period', label: 'Reporting period', group: 'Report details', type: 'string', description: 'Period covered by the report.', required: false },
    { key: 'prepared_date', label: 'Prepared date', group: 'Report details', type: 'date', description: 'Date the report was prepared.', required: false },
    { key: 'prepared_by', label: 'Prepared by', group: 'Report details', type: 'string', description: 'Organisation or person that prepared the report.', required: false },
    { key: 'entity_name', label: 'Entity name', group: 'Reporting entity', type: 'string', description: 'Name of the reporting entity.', required: true },
    { key: 'tax_id', label: 'GSTIN', group: 'Reporting entity', type: 'tax_id', description: 'Tax registration number of the entity.', required: false },
    { key: 'total_value', label: 'Total value', group: 'Key figures', type: 'currency', description: 'Total monetary value reported.', required: false },
    { key: 'change_percent', label: 'Period change', group: 'Key figures', type: 'percent', description: 'Percentage change over the previous period.', required: false },
    { key: 'units', label: 'Units', group: 'Key figures', type: 'string', description: 'Currency or unit of the reported figures.', required: false },
    { key: 'variance', label: 'Variance', group: 'Key figures', type: 'percent', description: 'Variance percentage.', required: false },
  ],
  Other: [
    { key: 'reference_number', label: 'Reference number', group: 'Document details', type: 'string', description: 'Reference identifier of the document.', required: false },
    { key: 'document_date', label: 'Document date', group: 'Document details', type: 'date', description: 'Date shown on the document.', required: false },
    { key: 'category', label: 'Category', group: 'Document details', type: 'string', description: 'Category of the document (for example Correspondence, Memo, Notice).', required: false },
    { key: 'department', label: 'Department', group: 'Document details', type: 'string', description: 'Owning department, if stated.', required: false },
    { key: 'title', label: 'Title', group: 'Summary', type: 'string', description: 'Document title or subject.', required: true },
    { key: 'owner', label: 'Document owner', group: 'Summary', type: 'string', description: 'Person or team named as owner or author.', required: false },
    { key: 'total_value', label: 'Declared value', group: 'Summary', type: 'currency', description: 'Any monetary value declared in the document.', required: false },
    { key: 'status', label: 'Record status', group: 'Summary', type: 'string', description: 'Status such as Current, Superseded, Draft.', required: false },
  ],
};

export function isDocumentType(value: string): value is DocumentTypeName {
  return (DOCUMENT_TYPES as readonly string[]).includes(value);
}

export function schemaFor(type: string): FieldDefinition[] {
  return EXTRACTION_SCHEMAS[isDocumentType(type) ? type : 'Other'];
}

/** Amount-like fields used by the arithmetic validation rules. */
export const AMOUNT_FIELD_KEYS = ['total_amount', 'declared_value', 'total_value', 'closing_balance'];

/** Fields that hold a tax registration number. */
export const TAX_FIELD_KEYS = ['vendor_tax_id', 'tax_id'];

/** Sensitive or financially critical keys that always warrant strict confidence thresholds. */
export const SENSITIVE_OR_CRITICAL_KEYS = new Set([
  'vendor_tax_id',
  'tax_id',
  'total_amount',
  'subtotal',
  'tax_amount',
  'tax_percent',
  'discount',
  'unit_price',
  'quantity',
  'declared_value',
  'total_value',
  'closing_balance',
  'opening_balance',
  'account_number',
  'document_number',
  'date_of_birth',
  'invoice_number',
  'certificate_number',
  'issuing_authority',
  'po_number',
]);

/** Sensitivity tier for automatic vs. authorized human verification routing. */
export type SensitivityLevel = 'low' | 'medium' | 'high';

export type SensitivityAction = 'auto_if_valid' | 'human_review';

export interface SensitivityPolicy {
  low: SensitivityAction;
  medium: SensitivityAction;
  high: SensitivityAction;
}

export const DEFAULT_SENSITIVITY_POLICY: SensitivityPolicy = {
  low: 'auto_if_valid',
  medium: 'auto_if_valid',
  high: 'human_review',
};

const SENSITIVITY_RANK: Record<SensitivityLevel, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

/** Baseline sensitivity classification by document type. */
export const DOCUMENT_SENSITIVITY: Record<DocumentTypeName, SensitivityLevel> = {
  'Identity Document': 'high',
  'Bank Statement': 'high',
  Invoice: 'medium',
  Contract: 'medium',
  'Purchase Order': 'medium',
  Form: 'medium',
  Report: 'medium',
  Certificate: 'low',
  Receipt: 'low',
  'Resume / CV': 'low',
  Other: 'low',
};

/** High-sensitivity keys requiring authorized approval under high-sensitivity policy.
 *  Ordinary personal details (holder_name, candidate_name, contact_email, phone, location)
 *  are intentionally NOT classified as high sensitivity. */
export const SENSITIVE_AUTH_KEYS = new Set(['account_number', 'date_of_birth']);

/** Medium-sensitivity financially or legally critical fields. */
export const MEDIUM_SENSITIVITY_KEYS = new Set([
  'vendor_tax_id',
  'tax_id',
  'total_amount',
  'subtotal',
  'tax_amount',
  'tax_percent',
  'discount',
  'unit_price',
  'quantity',
  'declared_value',
  'total_value',
  'closing_balance',
  'opening_balance',
  'invoice_number',
  'po_number',
  'certificate_number',
  'issuing_authority',
]);

export function fieldSensitivityLevel(documentType: string, fieldKey: string): SensitivityLevel {
  if (SENSITIVE_AUTH_KEYS.has(fieldKey)) return 'high';
  if (documentType === 'Identity Document' && fieldKey === 'document_number') return 'high';
  if (MEDIUM_SENSITIVITY_KEYS.has(fieldKey)) return 'medium';
  return 'low';
}

export function documentSensitivityLevel(
  documentType: string,
  populatedFieldKeys: string[] = [],
): SensitivityLevel {
  let highest: SensitivityLevel = isDocumentType(documentType)
    ? DOCUMENT_SENSITIVITY[documentType]
    : 'low';
  for (const key of populatedFieldKeys) {
    const level = fieldSensitivityLevel(documentType, key);
    if (SENSITIVITY_RANK[level] > SENSITIVITY_RANK[highest]) {
      highest = level;
    }
  }
  return highest;
}

export function requiresSensitiveAuthorization(documentType: string, fieldKey: string): boolean {
  return fieldSensitivityLevel(documentType, fieldKey) === 'high';
}

export function requiresSensitivityPolicyApproval(
  level: SensitivityLevel,
  policy: SensitivityPolicy,
): boolean {
  return policy[level] === 'human_review';
}

export interface DocumentContextMeta {
  name?: string | null;
  classificationReason?: string | null;
  textContent?: string | null;
  summary?: string | null;
  fields?: Array<{ key: string; value: string | null }>;
}

const EDUCATIONAL_DOC_PATTERN =
  /\b(on[\s-]?duty|od\s+letter|od\s+permission|od\s+request|bonafide|bona\s+fide|student\s+certificate|school\s+certificate|college\s+certificate|study\s+certificate|conduct\s+certificate|character\s+certificate|transfer\s+certificate|migration\s+certificate|permission\s+letter|leave\s+letter|leave\s+request|event\s+permission|attendance\s+(?:letter|certificate|request|record|sheet|shortage)|shortage\s+of\s+attendance|head\s+of\s+the\s+department|h\.?o\.?d\.?|principal|vice\s+principal|dean|college\s+of\s+engineering|arts\s+and\s+science|university|polytechnic|high\s+school|secondary\s+school|institute\s+of\s+technology|department\s+of|semester)\b/i;

/**
 * Detect legitimate college, school, or educational institution letters/certificates
 * (e.g. OD letters, bonafide certificates, student/school certificates, permission letters,
 * attendance documents). Does not weaken Invoice, Bank Statement, or Identity Document rules.
 */
export function isEducationalInstitutionDocument(
  documentType: string,
  context?: DocumentContextMeta,
): boolean {
  if (documentType !== 'Form' && documentType !== 'Certificate' && documentType !== 'Other') {
    return false;
  }
  const parts: string[] = [];
  if (context?.name) parts.push(context.name);
  if (context?.classificationReason) parts.push(context.classificationReason);
  if (context?.summary) parts.push(context.summary);
  if (context?.textContent) parts.push(context.textContent.slice(0, 4000));
  if (context?.fields) {
    for (const f of context.fields) {
      if (f.value) parts.push(f.value);
    }
  }
  const combined = parts.join(' ').trim();
  if (!combined) return false;
  return EDUCATIONAL_DOC_PATTERN.test(combined);
}

/**
 * Evaluate whether a schema field is mandatory for the specific document.
 * Educational letters/permission forms often lack a printed form_number, and
 * bonafide/student/school certificates often lack a credential certificate_number;
 * core identity & date fields (applicant_name, holder_name, issue_date) remain required.
 */
export function isFieldRequiredForDocument(
  documentType: string,
  def: FieldDefinition,
  context?: DocumentContextMeta,
): boolean {
  if (!def.required) return false;
  if (isEducationalInstitutionDocument(documentType, context)) {
    if (documentType === 'Form' && def.key === 'form_number') return false;
    if (documentType === 'Certificate' && def.key === 'certificate_number') return false;
  }
  return true;
}

/** Determine whether a field requires the strict confidence threshold (risk-based review). */
export function isCriticalOrSensitiveField(def: FieldDefinition): boolean {
  return def.required || def.type === 'tax_id' || def.type === 'currency' || SENSITIVE_OR_CRITICAL_KEYS.has(def.key);
}
