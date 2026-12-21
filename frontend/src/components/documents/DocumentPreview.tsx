import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { DocumentItem, ExtractedField } from '../../types';
import { buildExtraction } from '../../data/extraction';
import { cn } from '../../utils/cn';
import { formatMoney } from '../../utils/format';

type FieldSize = 'sm' | 'md' | 'lg' | 'xl';
type FieldAlign = 'left' | 'right' | 'center';

interface RenderFieldOptions {
  size?: FieldSize;
  hideLabel?: boolean;
  align?: FieldAlign;
  variant?: 'default' | 'dark';
}

type RenderField = (fieldId: string, options?: RenderFieldOptions) => ReactNode;

interface PaperProps {
  document: DocumentItem;
  fieldMap: Map<string, ExtractedField>;
  selectedFieldId: string | null;
  onSelectField?: (fieldId: string) => void;
  showRegions: boolean;
}

interface FieldBoxProps {
  fieldId: string;
  field?: ExtractedField;
  selectedFieldId: string | null;
  onSelectField?: (fieldId: string) => void;
  showRegions: boolean;
  size?: FieldSize;
  hideLabel?: boolean;
  align?: FieldAlign;
  variant?: 'default' | 'dark';
}

const sizeClass: Record<FieldSize, string> = {
  sm: 'doc-field--sm',
  md: '',
  lg: 'doc-field--lg',
  xl: 'doc-field--xl',
};

function FieldBox({
  fieldId,
  field,
  selectedFieldId,
  onSelectField,
  showRegions,
  size = 'md',
  hideLabel = false,
  align = 'left',
  variant = 'default',
}: FieldBoxProps) {
  const selected = selectedFieldId === fieldId;
  const flagged = field?.status === 'warning' || field?.status === 'error' || field?.status === 'missing';
  const isError = field?.status === 'error' || field?.status === 'missing';

  const highlight = !showRegions
    ? 'border-transparent'
    : selected
      ? 'z-10 border-blue-500 bg-blue-50/80 shadow-[0_0_0_0.28cqw_rgba(59,130,246,0.14)]'
      : isError
        ? 'border-red-400 bg-red-50/70'
        : flagged
          ? 'border-amber-400 border-dashed bg-amber-50/70'
          : 'border-emerald-300/80 bg-emerald-50/25';

  const baseVariant =
    variant === 'dark' && !selected ? 'bg-slate-900' : variant === 'dark' ? 'bg-slate-900' : '';
  const darkText = variant === 'dark' && !selected;

  const content = (
    <>
      {showRegions && selected && (
        <span className="doc-field-chip">
          {field?.label ?? fieldId} · {(field?.confidence ?? 0).toFixed(1)}%
        </span>
      )}
      {showRegions && flagged && !selected && (
        <span className={cn('doc-field-flag', isError ? 'doc-field-flag--red' : 'doc-field-flag--amber')} />
      )}
      {!hideLabel && (
        <span className="doc-field-label">{field?.label ?? fieldId.replace(/_/g, ' ')}</span>
      )}
      <span className="doc-field-value">{field?.value ?? '—'}</span>
    </>
  );

  const classes = cn(
    'doc-field',
    sizeClass[size],
    align === 'right' && 'doc-field--right',
    variant === 'dark' && 'doc-field--dark',
    baseVariant,
    highlight,
    onSelectField && 'cursor-pointer hover:border-blue-400',
    darkText && 'text-white',
  );

  if (onSelectField) {
    return (
      <button
        type="button"
        className={classes}
        onClick={() => onSelectField(fieldId)}
        aria-label={`Inspect ${field?.label ?? fieldId}`}
        aria-pressed={selected}
      >
        {content}
      </button>
    );
  }

  return <div className={classes}>{content}</div>;
}

function makeRenderer({
  fieldMap,
  selectedFieldId,
  onSelectField,
  showRegions,
}: Omit<PaperProps, 'document'>): RenderField {
  return (fieldId, options = {}) => (
    <FieldBox
      key={fieldId}
      fieldId={fieldId}
      field={fieldMap.get(fieldId)}
      selectedFieldId={selectedFieldId}
      onSelectField={onSelectField}
      showRegions={showRegions}
      size={options.size}
      hideLabel={options.hideLabel}
      align={options.align}
      variant={options.variant}
    />
  );
}

function initialsOf(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function PaperHeader({
  brand,
  caption,
  docTitle,
  rightCaption,
  renderField,
}: {
  brand: string;
  caption: string;
  docTitle: string;
  rightCaption?: string;
  renderField?: RenderField;
}) {
  return (
    <>
      <div className="flex items-start justify-between gap-[2cqw]">
        <div className="flex min-w-0 items-center gap-[1.3cqw]">
          <span
            className="flex h-[4.4cqw] w-[4.4cqw] shrink-0 items-center justify-center rounded-[0.9cqw] bg-slate-900 font-bold text-white"
            style={{ fontSize: '1.45cqw' }}
          >
            {initialsOf(brand)}
          </span>
          <div className="min-w-0">
            <p
              className="truncate font-bold leading-none text-slate-900"
              style={{ fontSize: '1.9cqw', letterSpacing: '-0.02em' }}
            >
              {brand}
            </p>
            <p className="doc-caption mt-[0.45cqw]">{caption}</p>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className="doc-title" style={{ fontSize: '3.3cqw' }}>
            {docTitle}
          </p>
          {rightCaption && <p className="doc-caption mt-[0.55cqw]">{rightCaption}</p>}
          {renderField?.('certificate_number', { size: 'sm', align: 'right' })}
        </div>
      </div>
      <div className="doc-rule mt-[2.1cqw]" />
    </>
  );
}

function InvoicePaper({ document, renderField, fieldMap }: PaperProps & { renderField: RenderField }) {
  const vendor = document.vendor ?? 'Vendor';
  const subtotalField = fieldMap.get('subtotal');
  const totalField = fieldMap.get('total_amount');
  const subtotal = Number((subtotalField?.value ?? '0').replace(/[^0-9.]/g, '')) || 0;
  const total = Number((totalField?.value ?? '0').replace(/[^0-9.]/g, '')) || 0;
  const paymentAmount = Math.round((total * 0.6122) / 100) * 100;
  const balanceDue = Math.max(0, Math.round((total - paymentAmount) * 100) / 100);
  const money = (value: number) => formatMoney(value);
  const rows = [
    { name: 'Cloud processing seats', detail: '12 seats · monthly', qty: 12, share: 0.46 },
    { name: 'Implementation & onboarding', detail: 'Professional services', qty: 1, share: 0.34 },
    { name: 'Support & monitoring', detail: 'Priority plan', qty: 1, share: 0.2 },
  ];
  const firstTwo = rows.slice(0, 2).map((row) => ({
    ...row,
    amount: Math.round(subtotal * row.share * 100) / 100,
  }));
  const lastAmount = Math.round((subtotal - firstTwo.reduce((sum, row) => sum + row.amount, 0)) * 100) / 100;
  const items = [...firstTwo, { ...rows[2], amount: lastAmount }];

  return (
    <div className="doc-paper-inner">
      <PaperHeader
        brand={vendor}
        caption="Tax invoice · Accounts receivable"
        docTitle="Invoice"
        rightCaption="Original · Page 1 of 2"
      />

      <div className="mt-[2.2cqw] grid grid-cols-3 gap-[1.1cqw]">
        {renderField('invoice_number')}
        {renderField('issue_date')}
        {renderField('due_date')}
      </div>

      <div className="mt-[2.2cqw] grid grid-cols-2 gap-[2cqw]">
        <div>
          <p className="doc-tag">From</p>
          <div className="mt-[0.7cqw] space-y-[0.55cqw]">
            {renderField('vendor_name')}
            {renderField('vendor_tax_id', { size: 'sm' })}
            <p className="doc-caption pl-[0.2cqw]">
              Plot 14, MIDC Industrial Area
              <br />
              Pune, Maharashtra 411019
            </p>
          </div>
        </div>
        <div>
          <p className="doc-tag">Bill to</p>
          <div className="mt-[0.7cqw] space-y-[0.55cqw]">
            {renderField('buyer_name')}
            <p className="doc-caption pl-[0.2cqw]">
              Bandra Kurla Complex, Unit 8
              <br />
              Mumbai, Maharashtra 400051
            </p>
          </div>
        </div>
      </div>

      <div className="mt-[2.3cqw]">
        <div className="doc-line-item border-b-slate-300">
          <span className="doc-tag">Description</span>
          <span className="doc-tag text-right">Qty</span>
          <span className="doc-tag text-right">Unit price</span>
          <span className="doc-tag text-right">Amount</span>
        </div>
        {items.map((item) => (
          <div key={item.name} className="doc-line-item">
            <div className="min-w-0">
              <p className="doc-body truncate font-semibold text-slate-800">{item.name}</p>
              <p className="doc-caption">{item.detail}</p>
            </div>
            <span className="doc-body text-right tabular-nums">{item.qty}</span>
            <span className="doc-body text-right tabular-nums">{money(item.amount / item.qty)}</span>
            <span className="doc-body text-right font-semibold tabular-nums text-slate-800">
              {money(item.amount)}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-[1.8cqw] flex justify-end">
        <div className="w-[43%] space-y-[0.55cqw]">
          {renderField('subtotal', { align: 'right' })}
          {renderField('tax_amount', { align: 'right' })}
          {renderField('total_amount', { size: 'lg', variant: 'dark', hideLabel: false })}
        </div>
      </div>

      <div className="mt-[1.2cqw] flex items-center justify-between gap-[1cqw] rounded-[0.6cqw] bg-slate-50 px-[0.9cqw] py-[0.6cqw]">
        <span className="doc-caption">
          <span className="font-semibold text-slate-600">Payment amount:</span> {money(paymentAmount)}
        </span>
        <span className="doc-caption">
          <span className="font-semibold text-slate-600">Balance due:</span> {money(balanceDue)}
        </span>
      </div>

      <div className="mt-auto flex items-end justify-between gap-[2cqw] border-t border-slate-200 pt-[1.2cqw]">
        <p className="doc-caption max-w-[62%]">
          <span className="font-semibold text-slate-600">Payment terms:</span> Net 30 from issue date.
          Please include the invoice number with your remittance.
        </p>
        <p className="doc-caption text-right">Synthetic demo document</p>
      </div>
    </div>
  );
}

function CertificatePaper({ document, renderField }: PaperProps & { renderField: RenderField }) {
  const issuer = fieldMapValue(document, 'Apex Compliance Ltd.');
  return (
    <div className="doc-paper-inner">
      <PaperHeader
        brand={issuer}
        caption="International Compliance Board · Registry copy"
        docTitle="Certificate"
        renderField={renderField}
      />

      <div className="mt-[2.2cqw] flex flex-1 flex-col items-center justify-center rounded-[1.2cqw] border-[0.32cqw] border-double border-slate-300 px-[4.2cqw] py-[2.6cqw] text-center">
        <span className="doc-kicker text-emerald-700">Verified compliance record</span>
        <p className="doc-title mt-[0.9cqw]" style={{ fontSize: '3.6cqw' }}>
          Certificate of Registration
        </p>
        <p className="doc-caption mt-[0.6cqw]">&amp; compliance status attestation</p>

        <p className="doc-body mt-[1.7cqw]">This certifies that</p>
        <div className="mt-[0.7cqw] w-full px-[4cqw]">
          {renderField('holder_name', { size: 'xl', hideLabel: true })}
        </div>
        <p className="doc-body mt-[1.2cqw] max-w-[86%]">
          is registered with the International Compliance Board and meets the requirements of the
          applicable compliance framework for the stated jurisdiction.
        </p>

        <div className="mt-[1.8cqw] w-full space-y-[0.55cqw]">
          <div className="grid grid-cols-2 gap-[0.9cqw]">
            {renderField('registration_number')}
            {renderField('status')}
          </div>
          <div className="grid grid-cols-2 gap-[0.9cqw]">
            {renderField('issue_date')}
            {renderField('expiry_date')}
          </div>
        </div>
      </div>

      <div className="mt-[1.8cqw] grid grid-cols-2 gap-[1.1cqw]">
        {renderField('issuing_authority', { size: 'sm' })}
        {renderField('jurisdiction', { size: 'sm' })}
      </div>

      <div className="mt-[1.8cqw] flex items-end justify-between gap-[2cqw]">
        <div>
          <div className="h-[0.2cqw] w-[21cqw] bg-slate-300" />
          <p className="doc-caption mt-[0.5cqw]">Registrar signature · Issued electronically</p>
        </div>
        <p className="doc-caption">Synthetic demo document</p>
      </div>
    </div>
  );
}

function fieldMapValue(document: DocumentItem, fallback: string): string {
  return document.vendor ?? fallback;
}

function FormPaper({ document, renderField }: PaperProps & { renderField: RenderField }) {
  return (
    <div className="doc-paper-inner">
      <PaperHeader
        brand={document.vendor ?? 'Applicant organisation'}
        caption="Supplier onboarding pack · Confidential"
        docTitle="Form"
        rightCaption="Page 1 of 3"
      />

      <div className="mt-[2.2cqw]">
        <p className="doc-kicker text-blue-700">Section 01</p>
        <h3 className="mt-[0.5cqw]" style={{ fontSize: '2.5cqw', fontWeight: 700, letterSpacing: '-0.025em', color: '#0f172a' }}>
          Application &amp; form details
        </h3>
        <div className="mt-[1.1cqw] grid grid-cols-2 gap-[0.8cqw]">
          {renderField('form_number')}
          {renderField('form_type')}
          {renderField('submission_date')}
          {renderField('reference_number')}
        </div>
      </div>

      <div className="doc-rule mt-[1.9cqw]" />

      <div className="mt-[1.7cqw]">
        <p className="doc-kicker text-blue-700">Section 02</p>
        <h3 className="mt-[0.5cqw]" style={{ fontSize: '2.3cqw', fontWeight: 700, letterSpacing: '-0.025em', color: '#0f172a' }}>
          Applicant details
        </h3>
        <div className="mt-[1.1cqw] grid grid-cols-2 gap-[0.8cqw]">
          {renderField('applicant_name')}
          {renderField('tax_id')}
          {renderField('contact_email')}
          {renderField('declared_value')}
        </div>
      </div>

      <div className="mt-[1.9cqw] rounded-[0.8cqw] border border-slate-200 bg-slate-50 px-[1.2cqw] py-[1.1cqw]">
        <p className="doc-tag">Declaration</p>
        <p className="doc-body mt-[0.55cqw]">
          The applicant confirms that the information supplied in this form is complete and accurate.
          The organisation agrees to notify the procurement team of any material change within 10
          business days.
        </p>
        <div className="mt-[1cqw] flex flex-wrap gap-x-[2cqw] gap-y-[0.5cqw]">
          {['Information accurate', 'Authority confirmed', 'Terms accepted'].map((item) => (
            <span key={item} className="doc-caption inline-flex items-center gap-[0.45cqw] font-medium text-slate-600">
              <span className="flex h-[1.6cqw] w-[1.6cqw] items-center justify-center rounded-[0.3cqw] bg-slate-900 text-white">
                <CheckCircle2 size="1.2cqw" />
              </span>
              {item}
            </span>
          ))}
        </div>
      </div>

      <div className="mt-auto flex items-end justify-between gap-[2cqw] pt-[1.8cqw]">
        <div>
          <div className="h-[0.2cqw] w-[24cqw] bg-slate-300" />
          <p className="doc-caption mt-[0.5cqw]">Authorised signatory · Name &amp; title</p>
        </div>
        <p className="doc-caption text-right">Synthetic demo document</p>
      </div>
    </div>
  );
}

function ReportPaper({ document, renderField, fieldMap }: PaperProps & { renderField: RenderField }) {
  const setup = document.vendor ?? 'Reporting entity';
  const change = fieldMap.get('change_percent')?.value ?? '+0.0%';
  const changePositive = !change.trim().startsWith('-');
  return (
    <div className="doc-paper-inner">
      <PaperHeader
        brand={setup}
        caption="Statement review · Prepared by Helix Research Group"
        docTitle="Report"
        rightCaption="Confidential · Page 1 of 4"
      />

      <div className="mt-[1.9cqw]">
        <p className="doc-kicker text-emerald-700">Period review</p>
        <h3 className="mt-[0.5cqw]" style={{ fontSize: '2.8cqw', fontWeight: 700, letterSpacing: '-0.03em', color: '#0f172a' }}>
          Quarterly Statement Review
        </h3>
        <p className="doc-body mt-[0.8cqw]">
          This report reconciles declared vendor values with the linked purchase order and invoice
          records for the reporting period. Figures are presented in Indian Rupees (INR) unless stated otherwise.
        </p>
      </div>

      <div className="mt-[1.5cqw] grid grid-cols-2 gap-[0.8cqw]">
        {renderField('report_number')}
        {renderField('reporting_period')}
        {renderField('prepared_date')}
        {renderField('prepared_by')}
      </div>

      <div className="doc-rule mt-[1.7cqw]" />

      <div className="mt-[1.4cqw]">
        <p className="doc-tag">Reporting entity</p>
        <div className="mt-[0.6cqw] grid grid-cols-2 gap-[0.8cqw]">
          {renderField('entity_name')}
          {renderField('tax_id')}
        </div>
      </div>

      <div className="mt-[1.4cqw]">
        <p className="doc-tag">Key figures</p>
        <div className="mt-[0.6cqw] grid grid-cols-2 gap-[0.8cqw]">
          {renderField('total_value', { size: 'lg' })}
          {renderField('change_percent', { size: 'lg' })}
          {renderField('units', { size: 'sm' })}
          {renderField('variance', { size: 'sm' })}
        </div>
      </div>

      <div className="mt-[1.4cqw] rounded-[0.8cqw] bg-slate-50 px-[1.1cqw] py-[0.9cqw]">
        <div className="flex items-center justify-between">
          <p className="doc-tag">Value trend · trailing 6 periods</p>
          <span
            className={cn(
              'font-semibold',
              changePositive ? 'text-emerald-700' : 'text-red-600',
            )}
            style={{ fontSize: '1.3cqw' }}
          >
            {change}
          </span>
        </div>
        <div className="mt-[0.9cqw] flex h-[5.5cqw] items-end gap-[1.1cqw]">
          {[42, 55, 48, 66, 61, 78, 72, 88].map((height, index) => (
            <span
              key={index}
              className={cn(
                'flex-1 rounded-t-[0.3cqw]',
                index === 7 ? 'bg-emerald-500' : 'bg-slate-300',
              )}
              style={{ height: `${height}%` }}
            />
          ))}
        </div>
      </div>

      <div className="mt-auto flex items-end justify-between gap-[2cqw] border-t border-slate-200 pt-[1.5cqw]">
        <p className="doc-caption max-w-[65%]">
          <span className="font-semibold text-slate-600">Basis of preparation:</span> Extracted values
          are compared with the vendor master and related source documents.
        </p>
        <p className="doc-caption text-right">Synthetic demo document</p>
      </div>
    </div>
  );
}

function OtherPaper({ document, renderField }: PaperProps & { renderField: RenderField }) {
  return (
    <div className="doc-paper-inner">
      <PaperHeader
        brand={document.vendor ?? 'Document owner'}
        caption="General record · Supporting documentation"
        docTitle="Record"
        rightCaption="Page 1 of 8"
      />

      <div className="mt-[2.3cqw]">
        <p className="doc-kicker text-violet-700">Supporting document</p>
        <h3 className="mt-[0.5cqw]" style={{ fontSize: '3cqw', fontWeight: 700, letterSpacing: '-0.03em', color: '#0f172a' }}>
          Document Summary Record
        </h3>
        <p className="doc-body mt-[0.8cqw]">
          This record captures the key metadata for a supporting file held in the document workspace.
          Use the extracted fields to route, approve or archive the record.
        </p>
      </div>

      <div className="mt-[1.7cqw] grid grid-cols-2 gap-[0.8cqw]">
        {renderField('reference_number')}
        {renderField('document_date')}
        {renderField('category')}
        {renderField('department')}
      </div>

      <div className="doc-rule mt-[1.7cqw]" />

      <div className="mt-[1.5cqw]">
        <p className="doc-tag">Summary</p>
        <div className="mt-[0.6cqw] grid grid-cols-2 gap-[0.8cqw]">
          {renderField('title')}
          {renderField('owner')}
          {renderField('total_value')}
          {renderField('status')}
        </div>
      </div>

      <div className="mt-[1.8cqw] rounded-[0.8cqw] border border-slate-200 bg-slate-50 px-[1.2cqw] py-[1.1cqw]">
        <p className="doc-tag">Processing note</p>
        <p className="doc-body mt-[0.55cqw]">
          Supporting records follow the standard extraction schema. Personal identifiers are redacted
          before publication, and the source file remains available in the audit trail.
        </p>
      </div>

      <div className="mt-auto flex items-end justify-between gap-[2cqw] pt-[1.8cqw]">
        <div>
          <div className="h-[0.2cqw] w-[22cqw] bg-slate-300" />
          <p className="doc-caption mt-[0.5cqw]">Record owner signature</p>
        </div>
        <p className="doc-caption text-right">Synthetic demo document</p>
      </div>
    </div>
  );
}

const PAPER_ASPECT: Record<DocumentItem['type'], string> = {
  Invoice: '1 / 1.12',
  Certificate: '1 / 1.414',
  Form: '1 / 1.08',
  Report: '1 / 1.1',
  Other: '1 / 1.08',
};

export interface DocumentPreviewProps {
  document: DocumentItem;
  fields?: ExtractedField[];
  selectedFieldId?: string | null;
  onSelectField?: (fieldId: string) => void;
  showRegions?: boolean;
  className?: string;
}

export function DocumentPreview({
  document,
  fields,
  selectedFieldId = null,
  onSelectField,
  showRegions = false,
  className,
}: DocumentPreviewProps) {
  const resolvedFields = useMemo(
    () => fields ?? buildExtraction(document).fields,
    [fields, document],
  );
  const fieldMap = useMemo(
    () => new Map(resolvedFields.map((field) => [field.id, field])),
    [resolvedFields],
  );
  const paperProps: PaperProps = {
    document,
    fieldMap,
    selectedFieldId,
    onSelectField,
    showRegions,
  };
  const renderField = makeRenderer(paperProps);

  return (
    <div
      className={cn(
        'doc-paper relative w-full overflow-hidden rounded-[5px] border border-slate-200 bg-white shadow-[0_14px_40px_-18px_rgba(15,23,42,0.35)]',
        className,
      )}
      style={{ aspectRatio: PAPER_ASPECT[document.type] }}
    >
      <span className="absolute left-[1.5cqw] top-[1.5cqw] z-20 rounded-[0.45cqw] border border-slate-200 bg-white/90 px-[0.8cqw] py-[0.3cqw] font-semibold uppercase tracking-[0.12em] text-slate-400" style={{ fontSize: '1.05cqw' }}>
        Demo preview
      </span>
      {document.type === 'Invoice' && <InvoicePaper {...paperProps} renderField={renderField} />}
      {document.type === 'Certificate' && (
        <CertificatePaper {...paperProps} renderField={renderField} />
      )}
      {document.type === 'Form' && <FormPaper {...paperProps} renderField={renderField} />}
      {document.type === 'Report' && <ReportPaper {...paperProps} renderField={renderField} />}
      {document.type === 'Other' && <OtherPaper {...paperProps} renderField={renderField} />}
    </div>
  );
}
