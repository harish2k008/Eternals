import JSZip from 'jszip';
import { prisma } from '../config/prisma.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { maskDocumentNumber, maskSensitiveFieldValue, maskSensitiveText } from '../utils/masking.js';
import { parseNumber } from './validation.service.js';
import type { AuthUser, InvoiceLineItem, MathValidationReport } from '../types/index.js';

export type ExportFormat = 'csv' | 'xlsx';

type CellValue = string | number | null | undefined;

interface SheetSpec {
  name: string;
  headers: string[];
  rows: CellValue[][];
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnLetter(indexZeroBased: number): string {
  let n = indexZeroBased;
  let letters = '';
  while (n >= 0) {
    letters = String.fromCharCode((n % 26) + 65) + letters;
    n = Math.floor(n / 26) - 1;
  }
  return letters;
}

function buildWorksheetXml(sheet: SheetSpec): string {
  const allRows: CellValue[][] = [sheet.headers, ...sheet.rows];
  const colWidths = sheet.headers.map((header, colIdx) => {
    let maxLen = header.length;
    for (const row of sheet.rows) {
      const len = row[colIdx] === null || row[colIdx] === undefined ? 0 : String(row[colIdx]).length;
      if (len > maxLen) maxLen = len;
    }
    return Math.min(48, Math.max(12, maxLen + 3));
  });

  const colsXml = colWidths
    .map((width, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`)
    .join('');

  const rowsXml = allRows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const styleId = rIdx === 0 ? '1' : '0';
      const cellsXml = row
        .map((cell, cIdx) => {
          if (cell === null || cell === undefined || cell === '') return '';
          const ref = `${columnLetter(cIdx)}${rowNum}`;
          if (typeof cell === 'number' && Number.isFinite(cell)) {
            return `<c r="${ref}" t="n" s="${styleId}"><v>${cell}</v></c>`;
          }
          const safe = escapeXml(String(cell));
          return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${safe}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}">${cellsXml}</row>`;
    })
    .join('');

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `<cols>${colsXml}</cols>`,
    `<sheetData>${rowsXml}</sheetData>`,
    '</worksheet>',
  ].join('');
}

async function buildXlsxBuffer(sheets: SheetSpec[]): Promise<Buffer> {
  const zip = new JSZip();

  const sheetOverrides = sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');

  zip.file(
    '[Content_Types].xml',
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '<Default Extension="xml" ContentType="application/xml"/>',
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
      sheetOverrides,
      '</Types>',
    ].join(''),
  );

  zip.file(
    '_rels/.rels',
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
      '</Relationships>',
    ].join(''),
  );

  const sheetEntries = sheets
    .map((sheet, i) => `<sheet name="${escapeXml(sheet.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('');

  zip.file(
    'xl/workbook.xml',
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
      `<sheets>${sheetEntries}</sheets>`,
      '</workbook>',
    ].join(''),
  );

  const wbRels = sheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join('');

  zip.file(
    'xl/_rels/workbook.xml.rels',
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      wbRels,
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
      '</Relationships>',
    ].join(''),
  );

  zip.file(
    'xl/styles.xml',
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      '<fonts count="2">',
      '<font><sz val="11"/><name val="Calibri"/></font>',
      '<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>',
      '</fonts>',
      '<fills count="3">',
      '<fill><patternFill patternType="none"/></fill>',
      '<fill><patternFill patternType="gray125"/></fill>',
      '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>',
      '</fills>',
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>',
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
      '<cellXfs count="2">',
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>',
      '</cellXfs>',
      '</styleSheet>',
    ].join(''),
  );

  sheets.forEach((sheet, i) => {
    zip.file(`xl/worksheets/sheet${i + 1}.xml`, buildWorksheetXml(sheet));
  });

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function escapeCsvCell(value: CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  let text = String(value);
  // Prevent CSV formula injection for untrusted strings.
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildCsvBuffer(sheets: SheetSpec[]): Buffer {
  const sections: string[] = [];
  for (const sheet of sheets) {
    if (sheets.length > 1) {
      sections.push(escapeCsvCell(`--- ${sheet.name} ---`));
    }
    sections.push(sheet.headers.map(escapeCsvCell).join(','));
    for (const row of sheet.rows) {
      sections.push(row.map(escapeCsvCell).join(','));
    }
    if (sheets.length > 1) sections.push('');
  }
  return Buffer.from(`\uFEFF${sections.join('\r\n')}`, 'utf8');
}

function humanWorkflowLabel(workflowState: string, humanReviewRequired: boolean): string {
  if (workflowState === 'APPROVED') {
    return humanReviewRequired ? 'Human Verified & Approved' : 'Auto-Verified & Approved';
  }
  if (workflowState === 'PENDING_REVIEW') return 'Awaiting Human Verification';
  if (workflowState === 'VERIFICATION_FAILED') return 'Verification Failed';
  if (workflowState === 'REJECTED') return 'Rejected';
  return 'Processing';
}

function humanFieldStatus(status: string): string {
  switch (status) {
    case 'validated':
      return 'Valid';
    case 'warning':
      return 'Needs Review';
    case 'error':
      return 'Invalid';
    case 'missing':
      return 'Missing';
    default:
      return 'Pending';
  }
}

const NUMERIC_FIELD_KEYS = new Set([
  'subtotal',
  'tax_amount',
  'total_amount',
  'discount',
  'unit_price',
  'quantity',
  'tax_percent',
  'declared_value',
  'total_value',
  'opening_balance',
  'closing_balance',
  'total_debits',
]);

function safeFilename(base: string, ext: ExportFormat): string {
  const cleaned = base
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${cleaned || 'eternals-export'}.${ext}`;
}

export async function exportDocumentsData(
  user: AuthUser,
  documentIds: string[],
  format: ExportFormat,
): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
  const uniqueIds = Array.from(new Set(documentIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw badRequest('Select at least one document to export.');
  }

  const documents = await prisma.document.findMany({
    where: { userId: user.id, id: { in: uniqueIds } },
    include: {
      extractions: {
        orderBy: { version: 'desc' },
        take: 1,
        include: { fields: { orderBy: { orderIndex: 'asc' } } },
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  });

  if (documents.length === 0) {
    throw notFound('No matching documents found to export.');
  }

  // Never export unresolved, rejected, failed, or still-processing documents as verified data.
  const unverified = documents.filter(
    (doc) => doc.workflowState !== 'APPROVED' || doc.status !== 'completed',
  );
  if (unverified.length > 0) {
    const names = unverified.slice(0, 3).map((d) => `"${d.name}"`).join(', ');
    throw conflict(
      unverified.length === 1
        ? `${names} has not completed verification yet. Complete Human Verification before exporting.`
        : `${unverified.length} selected documents (${names}${unverified.length > 3 ? ', …' : ''}) have not completed verification yet. Only verified documents can be exported.`,
    );
  }

  const extractedRows: CellValue[][] = [];
  const lineItemRows: CellValue[][] = [];
  const mathRows: CellValue[][] = [];

  for (const doc of documents) {
    const extraction = doc.extractions[0];
    const workflowLabel = humanWorkflowLabel(doc.workflowState, doc.humanReviewRequired);
    const reviewLabel = doc.humanReviewRequired ? 'Yes' : 'No (Auto-verified)';
    const math = extraction?.mathValidation as unknown as MathValidationReport | null;
    const mathStatus = !math?.applicable ? 'N/A' : math.passed ? 'Passed' : 'Mismatch';

    const fields = extraction?.fields ?? [];
    const idType = fields.find((f) => f.fieldKey === 'id_type')?.value ?? null;
    const maskCtx = { documentType: doc.documentType, documentName: doc.name, idType };
    const maskedDocNumber = maskDocumentNumber(doc.documentType, doc.documentNumber, maskCtx) ?? '';
    if (fields.length === 0) {
      extractedRows.push([
        doc.name,
        doc.documentType,
        workflowLabel,
        doc.verification,
        reviewLabel,
        mathStatus,
        'General',
        'Extraction status',
        'Not extracted yet',
        null,
        null,
        'Pending',
        doc.errorMessage ? maskSensitiveText(doc.errorMessage, maskCtx) : '',
      ]);
    } else {
      for (const field of fields) {
        const numericVal =
          NUMERIC_FIELD_KEYS.has(field.fieldKey) && field.value !== null ? parseNumber(field.value) : null;
        const maskedValue =
          maskSensitiveFieldValue(field.fieldKey, field.value, doc.documentType, maskCtx) ?? '';
        extractedRows.push([
          doc.name,
          doc.documentType,
          workflowLabel,
          doc.verification,
          reviewLabel,
          mathStatus,
          field.groupName,
          field.label,
          maskedValue,
          numericVal,
          field.value !== null ? Math.round(field.confidence * 10) / 10 : null,
          humanFieldStatus(field.status),
          field.note ? maskSensitiveText(field.note, maskCtx) : '',
        ]);
      }
    }

    const items = Array.isArray(extraction?.lineItems)
      ? (extraction.lineItems as unknown as InvoiceLineItem[])
      : [];
    for (const item of items) {
      lineItemRows.push([
        doc.name,
        maskedDocNumber,
        maskSensitiveText(item.description, maskCtx),
        item.quantity,
        item.unitPrice,
        item.taxPercent,
        item.taxAmount,
        item.discount,
        item.lineTotal,
      ]);
    }

    if (math && Array.isArray(math.checks) && math.checks.length > 0) {
      for (const check of math.checks) {
        mathRows.push([
          doc.name,
          check.label,
          check.formula,
          check.expected,
          check.actual,
          check.difference,
          check.tolerance,
          check.passed ? 'Valid' : 'Mismatch',
          maskSensitiveText(check.message, maskCtx),
        ]);
      }
    }
  }

  const sheets: SheetSpec[] = [
    {
      name: 'Extracted Data',
      headers: [
        'Document Name',
        'Document Type',
        'Verification Status',
        'Validation Result',
        'Human Review Required',
        'Math Validation',
        'Section',
        'Field',
        'Extracted Value',
        'Numeric Value',
        'Confidence (%)',
        'Field Validation',
        'Notes',
      ],
      rows: extractedRows,
    },
  ];

  if (lineItemRows.length > 0) {
    sheets.push({
      name: 'Invoice Line Items',
      headers: [
        'Document Name',
        'Invoice Number',
        'Description',
        'Quantity',
        'Unit Price',
        'Tax (%)',
        'Tax Amount',
        'Discount',
        'Line Total',
      ],
      rows: lineItemRows,
    });
  }

  if (mathRows.length > 0) {
    sheets.push({
      name: 'Math Validation',
      headers: [
        'Document Name',
        'Check',
        'Formula',
        'Expected',
        'Extracted',
        'Difference',
        'Tolerance',
        'Status',
        'Details',
      ],
      rows: mathRows,
    });
  }

  await prisma.auditLog.create({
    data: {
      userId: user.id,
      documentId: documents.length === 1 ? documents[0].id : null,
      action: 'extraction.exported',
      title: `Exported verified data (${format.toUpperCase()})`,
      detail: `Exported ${documents.length} document${documents.length === 1 ? '' : 's'} as ${format.toUpperCase()}.`,
    },
  });

  const baseName =
    documents.length === 1
      ? `${documents[0].name}-verified`
      : `eternals-verified-export-${new Date().toISOString().slice(0, 10)}`;

  if (format === 'xlsx') {
    const buffer = await buildXlsxBuffer(sheets);
    return {
      buffer,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      filename: safeFilename(baseName, 'xlsx'),
    };
  }

  const buffer = buildCsvBuffer(sheets);
  return {
    buffer,
    mimeType: 'text/csv; charset=utf-8',
    filename: safeFilename(baseName, 'csv'),
  };
}
