import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/gemini.service.js', () => ({
  classifyDocument: vi.fn(),
  extractDocument: vi.fn(),
  transcribeDocumentImage: vi.fn(async () => ({
    containsHandwriting: false,
    transcribedText: null,
    handwritingUncertainty: [],
  })),
  isGeminiConfigured: vi.fn(() => true),
  getGeminiModel: vi.fn(() => 'gemini-test-model'),
  getGeminiFallbackModel: vi.fn(() => 'gemini-fallback-test-model'),
}));

import { classifyDocument, extractDocument } from '../src/services/gemini.service.js';
import { prisma } from '../src/config/prisma.js';
import { parseDate, validateFields } from '../src/services/validation.service.js';
import {
  app,
  auth,
  buildPdf,
  registerAndLogin,
  resetDatabase,
  waitForJob,
} from './helpers.js';

const classifyMock = vi.mocked(classifyDocument);
const extractMock = vi.mocked(extractDocument);

function invoiceClassification(docNumber = 'INV-2025-100') {
  return {
    documentType: 'Invoice',
    vendor: 'Acme Supplies Pvt Ltd',
    documentNumber: docNumber,
    confidence: 98,
    language: 'en',
    summary: 'Commercial invoice from Acme Supplies Pvt Ltd.',
  };
}

function makeInvoiceFields(
  overrides: Record<string, { value: string | null; confidence?: number; evidence?: string | null }> = {},
) {
  const base: Array<{
    key: string;
    value: string | null;
    confidence: number;
    evidence: string | null;
    page: number;
  }> = [
    { key: 'invoice_number', value: 'INV-2025-100', confidence: 98, evidence: 'Invoice No: INV-2025-100', page: 1 },
    { key: 'issue_date', value: '30 July 2025', confidence: 98, evidence: 'Issue Date: 30 July 2025', page: 1 },
    { key: 'due_date', value: '10 August 2025', confidence: 97, evidence: 'Due Date: 10 August 2025', page: 1 },
    { key: 'vendor_name', value: 'Acme Supplies Pvt Ltd', confidence: 99, evidence: 'Acme Supplies Pvt Ltd', page: 1 },
    { key: 'vendor_tax_id', value: '27AABCN1234F1Z5', confidence: 97, evidence: 'GSTIN: 27AABCN1234F1Z5', page: 1 },
    { key: 'buyer_name', value: 'Eternals Corp', confidence: 98, evidence: 'Bill To: Eternals Corp', page: 1 },
    { key: 'subtotal', value: '₹1,000.00', confidence: 98, evidence: 'Subtotal: ₹1,000.00', page: 1 },
    { key: 'tax_percent', value: '18%', confidence: 98, evidence: 'GST 18%', page: 1 },
    { key: 'tax_amount', value: '₹180.00', confidence: 98, evidence: 'Tax: ₹180.00', page: 1 },
    { key: 'total_amount', value: '₹1,180.00', confidence: 98, evidence: 'Total: ₹1,180.00', page: 1 },
  ];
  return base.map((field) => {
    const ov = overrides[field.key];
    if (!ov) return field;
    return {
      ...field,
      value: ov.value,
      confidence: ov.confidence ?? field.confidence,
      evidence: ov.evidence !== undefined ? ov.evidence : field.evidence,
    };
  });
}

async function uploadInvoice(token: string, filename = 'invoice.pdf') {
  const res = await request(app)
    .post('/api/documents/upload')
    .set(auth(token))
    .attach(
      'files',
      buildPdf('TAX INVOICE INV-2025-100 Acme Supplies Pvt Ltd Issue Date 30 July 2025 Total 1180'),
      { filename, contentType: 'application/pdf' },
    );
  expect(res.status).toBe(201);
  return res.body.uploaded[0] as { document: { id: string }; jobId: string };
}

beforeEach(async () => {
  await resetDatabase();
  classifyMock.mockReset();
  extractMock.mockReset();
  classifyMock.mockResolvedValue(invoiceClassification());
});

describe('Invoice date parsing & validation classification (unit)', () => {
  it('validates real calendar dates across formats and rejects impossible dates', () => {
    expect(parseDate('30 July 2025')?.toISOString()).toBe('2025-07-30T00:00:00.000Z');
    expect(parseDate('10 July 2025')?.toISOString()).toBe('2025-07-10T00:00:00.000Z');
    expect(parseDate('30/07/2025')?.toISOString()).toBe('2025-07-30T00:00:00.000Z');
    expect(parseDate('2025-07-30')?.toISOString()).toBe('2025-07-30T00:00:00.000Z');
    expect(parseDate('2024-02-29')?.toISOString()).toBe('2024-02-29T00:00:00.000Z');
    expect(parseDate('2025-02-29')).toBeNull();
    expect(parseDate('31 February 2025')).toBeNull();
    expect(parseDate('32 July 2025')).toBeNull();
    expect(parseDate('not-a-date')).toBeNull();
  });

  it('scenario 1: due date after issue date passes with zero errors and zero warnings', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: makeInvoiceFields({
        issue_date: { value: '30 July 2025' },
        due_date: { value: '15 August 2025' },
      }),
      suspiciousValues: [],
      confidenceThreshold: 92,
      now: new Date('2025-08-01T00:00:00Z'),
    });
    expect(outcome.mandatoryErrorsCount).toBe(0);
    expect(outcome.errorsCount).toBe(0);
    expect(outcome.optionalInconsistenciesCount).toBe(0);
    expect(outcome.warningsCount).toBe(0);
    expect(outcome.flaggedCount).toBe(0);
    expect(outcome.verification).toBe('passed');
    expect(outcome.documentStatus).toBe('completed');
    expect(outcome.results.some((r) => r.rule === 'date_order_inconsistency')).toBe(false);
  });

  it('treats same-day issue_date (ISO) and due_date (DMY) as consistent without timezone drift', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: makeInvoiceFields({
        issue_date: { value: '2025-07-30' },
        due_date: { value: '30/07/2025' },
      }),
      suspiciousValues: [{ field: 'due_date', issue: 'Due date is prior to the issue date.' }],
      confidenceThreshold: 92,
      now: new Date('2025-07-30T00:00:00Z'),
    });
    expect(outcome.errorsCount).toBe(0);
    expect(outcome.optionalInconsistenciesCount).toBe(0);
    expect(outcome.verification).toBe('passed');
    expect(outcome.results.some((r) => r.rule === 'ai_date_order_rejected' && r.passed)).toBe(true);
  });

  it('scenario 2: due date before issue date (even with AI suspiciousValues) is an optional_inconsistency, NOT a mandatory error', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: makeInvoiceFields({
        issue_date: { value: '30 July 2025' },
        due_date: { value: '10 July 2025' },
      }),
      suspiciousValues: [{ field: 'due_date', issue: 'Due date is prior to the issue date.' }],
      confidenceThreshold: 92,
      now: new Date('2026-12-22T00:00:00Z'),
    });

    const issue = outcome.fields.find((f) => f.fieldKey === 'issue_date')!;
    const due = outcome.fields.find((f) => f.fieldKey === 'due_date')!;
    // Both extracted dates are preserved verbatim without silent mutation.
    expect(issue.value).toBe('30 July 2025');
    expect(due.value).toBe('10 July 2025');
    expect(issue.status).toBe('validated');
    expect(due.status).toBe('warning');

    // Separate counts: optional inconsistency MUST NOT be counted as a mandatory error.
    expect(outcome.mandatoryErrorsCount).toBe(0);
    expect(outcome.errorsCount).toBe(0);
    expect(outcome.optionalInconsistenciesCount).toBe(1);
    expect(outcome.warningsCount).toBe(1);
    expect(outcome.informationalWarningsCount).toBeGreaterThanOrEqual(1); // due_date_past_info + ai_date_order_superseded
    expect(outcome.verification).toBe('flagged');
    expect(outcome.documentStatus).toBe('requires_review');

    const dateOrderRule = outcome.results.find((r) => r.rule === 'date_order_inconsistency');
    expect(dateOrderRule).toMatchObject({
      fieldKey: 'due_date',
      severity: 'warning',
      category: 'optional_inconsistency',
      passed: false,
    });
    expect(dateOrderRule?.message).toContain('10 July 2025');
    expect(dateOrderRule?.message).toContain('30 July 2025');
    expect(outcome.results.some((r) => r.rule === 'ai_inconsistency' && !r.passed)).toBe(false);
    expect(outcome.verificationReason).toContain('Optional-field inconsistency');
  });

  it('scenario 2b: handles AI flagging the date-order inconsistency on issue_date instead of due_date', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: makeInvoiceFields({
        issue_date: { value: '30 July 2025' },
        due_date: { value: '10 July 2025' },
      }),
      suspiciousValues: [{ field: 'issue_date', issue: 'Issue date is after the due date.' }],
      confidenceThreshold: 92,
    });
    expect(outcome.errorsCount).toBe(0);
    expect(outcome.optionalInconsistenciesCount).toBe(1);
    expect(outcome.fields.find((f) => f.fieldKey === 'issue_date')?.status).toBe('validated');
    expect(outcome.fields.find((f) => f.fieldKey === 'due_date')?.status).toBe('warning');
  });

  it('scenario 3: missing optional due date passes validation cleanly', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: makeInvoiceFields({ due_date: { value: null } }),
      suspiciousValues: [],
      confidenceThreshold: 92,
      now: new Date('2025-08-01T00:00:00Z'),
    });
    expect(outcome.fields.find((f) => f.fieldKey === 'due_date')?.status).toBe('validated');
    expect(outcome.mandatoryErrorsCount).toBe(0);
    expect(outcome.optionalInconsistenciesCount).toBe(0);
    expect(outcome.verification).toBe('passed');
    expect(outcome.documentStatus).toBe('completed');
  });

  it('validates format of optional due date when present and blocks invalid actual dates', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: makeInvoiceFields({ due_date: { value: '31 February 2025' } }),
      suspiciousValues: [],
      confidenceThreshold: 92,
    });
    expect(outcome.fields.find((f) => f.fieldKey === 'due_date')?.status).toBe('error');
    expect(outcome.mandatoryErrorsCount).toBe(1);
    expect(outcome.verification).toBe('mismatch');
  });

  it('scenario 4: missing mandatory issue date remains a blocking mandatory error', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: makeInvoiceFields({ issue_date: { value: null } }),
      suspiciousValues: [],
      confidenceThreshold: 92,
    });
    expect(outcome.fields.find((f) => f.fieldKey === 'issue_date')?.status).toBe('missing');
    expect(outcome.mandatoryErrorsCount).toBe(1);
    expect(outcome.verification).toBe('mismatch');
    expect(outcome.documentStatus).toBe('requires_review');
  });

  it('scenario 5: incorrect subtotal or tax calculation remains a blocking mandatory error', () => {
    const badTax = validateFields({
      documentType: 'Invoice',
      fields: makeInvoiceFields({
        subtotal: { value: '₹1,000.00' },
        tax_percent: { value: '18%' },
        tax_amount: { value: '₹250.00' },
        total_amount: { value: '₹1,250.00' },
      }),
      suspiciousValues: [],
      confidenceThreshold: 92,
    });
    expect(badTax.mathValidation?.passed).toBe(false);
    expect(badTax.fields.find((f) => f.fieldKey === 'tax_amount')?.status).toBe('error');
    expect(badTax.mandatoryErrorsCount).toBeGreaterThanOrEqual(1);
    expect(badTax.verification).toBe('mismatch');

    const badSubtotal = validateFields({
      documentType: 'Invoice',
      fields: makeInvoiceFields({
        subtotal: { value: '₹1,200.00' },
        tax_percent: { value: '18%' },
        tax_amount: { value: '₹216.00' },
        total_amount: { value: '₹1,416.00' },
      }),
      lineItems: [
        { description: 'Consulting', quantity: 2, unitPrice: 500, taxPercent: 18, taxAmount: 180, discount: 0, lineTotal: 1000 },
      ],
      suspiciousValues: [],
      confidenceThreshold: 92,
    });
    expect(badSubtotal.mathValidation?.passed).toBe(false);
    expect(badSubtotal.fields.find((f) => f.fieldKey === 'subtotal')?.status).toBe('error');
    expect(badSubtotal.mandatoryErrorsCount).toBeGreaterThanOrEqual(1);
  });

  it('scenario 6: incorrect grand total remains a blocking mandatory error', () => {
    const badTotal = validateFields({
      documentType: 'Invoice',
      fields: makeInvoiceFields({ total_amount: { value: '₹1,500.00' } }),
      suspiciousValues: [],
      confidenceThreshold: 92,
    });
    expect(badTotal.mathValidation?.passed).toBe(false);
    expect(badTotal.fields.find((f) => f.fieldKey === 'total_amount')?.status).toBe('error');
    expect(badTotal.mandatoryErrorsCount).toBe(1);
    expect(badTotal.verification).toBe('mismatch');
  });

  it('keeps genuine mandatory errors blocking even when optional due date is also inconsistent', () => {
    const outcome = validateFields({
      documentType: 'Invoice',
      fields: makeInvoiceFields({
        issue_date: { value: '30 July 2025' },
        due_date: { value: '10 July 2025' },
        total_amount: { value: '₹1,500.00' },
      }),
      suspiciousValues: [{ field: 'due_date', issue: 'Due date is prior to the issue date.' }],
      confidenceThreshold: 92,
    });
    expect(outcome.fields.find((f) => f.fieldKey === 'due_date')?.status).toBe('warning');
    expect(outcome.fields.find((f) => f.fieldKey === 'total_amount')?.status).toBe('error');
    expect(outcome.mandatoryErrorsCount).toBe(1);
    expect(outcome.optionalInconsistenciesCount).toBe(1);
    expect(outcome.verification).toBe('mismatch');
  });
});

describe('Invoice date inconsistency Human Verification end-to-end', () => {
  it('scenarios 7, 8 & 10: reviewer sees both dates, accepts with non-blocking warning preserved in audit history, and refresh does not duplicate', async () => {
    const { token, user } = await registerAndLogin('inv-accept@example.com', 'Reviewer One');
    extractMock.mockResolvedValue({
      fields: makeInvoiceFields({
        issue_date: { value: '30 July 2025', evidence: 'Invoice Date: 30 July 2025' },
        due_date: { value: '10 July 2025', evidence: 'Due Date: 10 July 2025' },
      }),
      missingFields: [],
      suspiciousValues: [{ field: 'due_date', issue: 'Due date is prior to the issue date.' }],
      summary: 'Valid invoice with optional due date earlier than issue date.',
    });

    const { document, jobId } = await uploadInvoice(token, 'date-inconsistency.pdf');
    await waitForJob(jobId);

    // 1. Check Review Queue payload
    const queueRes = await request(app).get('/api/reviews').set(auth(token));
    expect(queueRes.status).toBe(200);
    expect(queueRes.body).toHaveLength(1);
    const reviewCase = queueRes.body[0];
    expect(reviewCase.documentId).toBe(document.id);
    expect(reviewCase.canAccept).toBe(true);
    expect(reviewCase.blockingReasons).toEqual([]);
    expect(reviewCase.validationSummary).toMatchObject({
      mandatoryErrors: 0,
      optionalInconsistencies: 1,
    });
    expect(reviewCase.validationSummary.informationalWarnings).toBeGreaterThanOrEqual(1);

    const dueFlag = reviewCase.flags.find((f: { fieldId: string }) => f.fieldId === 'due_date');
    expect(dueFlag).toBeTruthy();
    expect(dueFlag.status).toBe('warning');
    expect(dueFlag.validationCategory).toBe('optional_inconsistency');
    expect(dueFlag.issueCategory).toBe('date_inconsistency');
    expect(dueFlag.comparisonDates).toMatchObject({
      issueDateValue: '30 July 2025',
      dueDateValue: '10 July 2025',
    });
    expect(dueFlag.evidence.some((e: { snippet: string }) => e.snippet.includes('10 July 2025'))).toBe(true);
    expect(dueFlag.evidence.some((e: { snippet: string }) => e.snippet.includes('30 July 2025'))).toBe(true);

    // 2. Accept the invoice
    const acceptRes = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Verified vendor typo in optional due date.' });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.finalized).toBe(true);
    expect(acceptRes.body.workflowState).toBe('APPROVED');
    expect(acceptRes.body.documentStatus).toBe('completed');
    expect(acceptRes.body.verification).toBe('passed');

    // 3. Extracted dates remain preserved unmodified
    const extRes = await request(app).get(`/api/documents/${document.id}/extraction`).set(auth(token));
    expect(extRes.body.fields.find((f: { id: string }) => f.id === 'issue_date').value).toBe('30 July 2025');
    expect(extRes.body.fields.find((f: { id: string }) => f.id === 'due_date').value).toBe('10 July 2025');

    // 4. Audit history preserves reviewer decision, timestamp, and warning
    const audits = await prisma.auditLog.findMany({
      where: { documentId: document.id, action: { in: ['review.approved', 'verification.sealed'] } },
      orderBy: { createdAt: 'asc' },
    });
    expect(audits).toHaveLength(2);
    expect(audits[0].detail).toContain('10 July 2025');
    expect(audits[0].detail).toContain('30 July 2025');
    expect(audits[1].detail).toContain('10 July 2025');
    expect(audits[1].createdAt).toBeTruthy();

    const closedCase = await prisma.reviewCase.findFirstOrThrow({ where: { documentId: document.id } });
    expect(closedCase.status).toBe('accepted');
    expect(closedCase.activeDocumentId).toBeNull();
    expect(closedCase.reviewerId).toBe(user.id);
    expect(closedCase.reviewedAt).toBeTruthy();
    expect(closedCase.comments).toContain('10 July 2025');

    // 5. Validation check retains the warning category even after acceptance
    const valRes = await request(app).get(`/api/documents/${document.id}/validation`).set(auth(token));
    const persistedWarning = valRes.body.results.find((r: { rule: string }) => r.rule === 'date_order_inconsistency');
    expect(persistedWarning).toMatchObject({
      severity: 'warning',
      category: 'optional_inconsistency',
      passed: false,
    });

    // 6. Export works and preserves both dates
    const csvRes = await request(app).get(`/api/documents/${document.id}/export?format=csv`).set(auth(token));
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('30 July 2025');
    expect(csvRes.text).toContain('10 July 2025');

    // 7. Scenario 10: Refreshing review queue, documents, pipeline does NOT recreate review cases
    for (let i = 0; i < 3; i += 1) {
      const q = await request(app).get('/api/reviews').set(auth(token));
      expect(q.body).toHaveLength(0);
    }
    expect(await prisma.reviewCase.count({ where: { documentId: document.id } })).toBe(1);
    const pipelineRes = await request(app).get(`/api/documents/${document.id}/pipeline`).set(auth(token));
    const verifyStage = pipelineRes.body.stages.find((s: { id: string }) => s.id === 'verification');
    expect(verifyStage.status).toBe('completed');
    expect(verifyStage.output.workflowState).toBe('APPROVED');
    expect(verifyStage.output.finalApprovalSealed).toBe(true);
    expect(verifyStage.output.acceptedWarnings?.length).toBe(1);
  });

  it('scenario 9 & 10: reviewer rejects an invoice with optional date inconsistency and refresh keeps it rejected', async () => {
    const { token, user } = await registerAndLogin('inv-reject@example.com', 'Reviewer Two');
    extractMock.mockResolvedValue({
      fields: makeInvoiceFields({
        issue_date: { value: '30 July 2025' },
        due_date: { value: '10 July 2025' },
      }),
      missingFields: [],
      suspiciousValues: [{ field: 'due_date', issue: 'Due date is prior to the issue date.' }],
      summary: 'Invoice with suspicious due date.',
    });

    const { document, jobId } = await uploadInvoice(token, 'reject-date.pdf');
    await waitForJob(jobId);

    const rejectRes = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'rejected', comments: 'Vendor confirmed due date should be reissued.' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.workflowState).toBe('REJECTED');
    expect(rejectRes.body.documentStatus).toBe('failed');

    // Refresh checks
    expect((await request(app).get('/api/reviews').set(auth(token))).body).toHaveLength(0);
    expect(await prisma.reviewCase.count({ where: { documentId: document.id } })).toBe(1);
    const closedCase = await prisma.reviewCase.findFirstOrThrow({ where: { documentId: document.id } });
    expect(closedCase.status).toBe('rejected');
    expect(closedCase.activeDocumentId).toBeNull();
    expect(closedCase.reviewerId).toBe(user.id);
    expect(closedCase.comments).toBe('Vendor confirmed due date should be reissued.');

    // Export remains blocked for rejected invoice
    const csvRes = await request(app).get(`/api/documents/${document.id}/export?format=csv`).set(auth(token));
    expect(csvRes.status).toBe(409);
  });

  it('keeps genuine mandatory math failure blocking on Accept even if optional date inconsistency is also present', async () => {
    const { token } = await registerAndLogin('inv-block@example.com', 'Reviewer Three');
    extractMock.mockResolvedValue({
      fields: makeInvoiceFields({
        issue_date: { value: '30 July 2025' },
        due_date: { value: '10 July 2025' },
        total_amount: { value: '₹1,500.00' },
      }),
      missingFields: [],
      suspiciousValues: [{ field: 'due_date', issue: 'Due date is prior to the issue date.' }],
      summary: 'Invoice with wrong grand total and early due date.',
    });

    const { document, jobId } = await uploadInvoice(token, 'math-and-date.pdf');
    await waitForJob(jobId);

    const queueRes = await request(app).get('/api/reviews').set(auth(token));
    const reviewCase = queueRes.body.find((c: { documentId: string }) => c.documentId === document.id);
    expect(reviewCase.canAccept).toBe(false);
    expect(reviewCase.validationSummary.mandatoryErrors).toBe(1);
    expect(reviewCase.validationSummary.optionalInconsistencies).toBe(1);

    const acceptAttempt = await request(app)
      .post(`/api/documents/${document.id}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Attempted override' });
    expect(acceptAttempt.status).toBe(409);
    expect(acceptAttempt.body.error.message).toContain('Grand total');
    expect(acceptAttempt.body.error.message).not.toContain('Due date (invalid)');
  });

  it('reclassifies legacy persisted ai_inconsistency date-order errors so existing invoices can be accepted', async () => {
    const { token, user } = await registerAndLogin('inv-legacy@example.com', 'Legacy Reviewer');
    const doc = await prisma.document.create({
      data: {
        userId: user.id,
        name: 'legacy-invoice.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        sizeBytes: 1200,
        checksum: 'legacy-checksum-1',
        storagePath: `${user.id}/legacy-invoice.pdf`,
        documentType: 'Invoice',
        status: 'requires_review',
        workflowState: 'PENDING_REVIEW',
        verification: 'mismatch',
        humanReviewRequired: true,
        sensitivityLevel: 'medium',
        uploadedBy: user.fullName,
      },
    });
    const extraction = await prisma.extractionResult.create({
      data: {
        documentId: doc.id,
        version: 1,
        documentType: 'Invoice',
        model: 'test',
        flaggedCount: 1,
        suspiciousValues: [{ field: 'due_date', issue: 'Due date is prior to the issue date.' }],
        fields: {
          create: makeInvoiceFields({
            issue_date: { value: '30 July 2025' },
            due_date: { value: '10 July 2025' },
          }).map((f, idx) => ({
            fieldKey: f.key,
            label: f.key === 'due_date' ? 'Due date' : f.key === 'issue_date' ? 'Invoice date' : f.key,
            groupName: 'Details',
            value: f.value,
            originalValue: f.value,
            confidence: f.confidence,
            status: f.key === 'due_date' ? 'error' : 'validated',
            reviewStatus: f.key === 'due_date' ? 'pending' : 'not_required',
            evidence: f.evidence,
            page: 1,
            regionId: `R-${String(idx + 1).padStart(2, '0')}`,
            note: f.key === 'due_date' ? 'Due date: Due date is prior to the issue date.' : null,
            orderIndex: idx,
          })),
        },
      },
    });
    await prisma.validationResult.create({
      data: {
        documentId: doc.id,
        extractionId: extraction.id,
        rule: 'ai_inconsistency',
        fieldKey: 'due_date',
        severity: 'error',
        passed: false,
        message: 'Due date: Due date is prior to the issue date.',
      },
    });
    await prisma.reviewCase.create({
      data: {
        documentId: doc.id,
        activeDocumentId: doc.id,
        userId: user.id,
        status: 'open',
        sensitivityLevel: 'medium',
        reason: '1 required or invalid field need attention.',
      },
    });

    const queueRes = await request(app).get('/api/reviews').set(auth(token));
    expect(queueRes.body).toHaveLength(1);
    expect(queueRes.body[0].canAccept).toBe(true);
    expect(queueRes.body[0].blockingReasons).toEqual([]);
    const dueFlag = queueRes.body[0].flags.find((f: { fieldId: string }) => f.fieldId === 'due_date');
    expect(dueFlag.status).toBe('warning');
    expect(dueFlag.issueCategory).toBe('date_inconsistency');
    expect(dueFlag.validationCategory).toBe('optional_inconsistency');

    const acceptRes = await request(app)
      .post(`/api/documents/${doc.id}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Accepted legacy invoice with early due date.' });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.finalized).toBe(true);
    expect(acceptRes.body.workflowState).toBe('APPROVED');
  });
});
