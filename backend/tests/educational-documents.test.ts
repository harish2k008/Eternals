import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/gemini.service.js', () => ({
  classifyDocument: vi.fn(),
  extractDocument: vi.fn(),
  transcribeDocumentImage: vi.fn(async () => ({ containsHandwriting: false, transcribedText: null, handwritingUncertainty: [] })),
  isGeminiConfigured: vi.fn(() => true),
  getGeminiModel: vi.fn(() => 'gemini-test-model'),
  getGeminiFallbackModel: vi.fn(() => 'gemini-fallback-test-model'),
}));

import { classifyDocument, extractDocument } from '../src/services/gemini.service.js';
import { prisma } from '../src/config/prisma.js';
import { parseDate } from '../src/services/validation.service.js';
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

function odLetterExtraction(overrides?: {
  applicantName?: string | null;
  submissionDate?: string | null;
  formType?: string;
  applicantConf?: number;
}) {
  return {
    fields: [
      { key: 'form_number', value: null, confidence: 0, evidence: null, page: 1 },
      {
        key: 'form_type',
        value: overrides?.formType ?? 'Permission Letter for on-duty',
        confidence: 99,
        evidence: 'Permission Letter for on-duty',
        page: 1,
      },
      {
        key: 'submission_date',
        value: overrides?.submissionDate === undefined ? '19/12/26' : overrides.submissionDate,
        confidence: 95,
        evidence: '19/12/26',
        page: 1,
      },
      { key: 'reference_number', value: null, confidence: 0, evidence: null, page: 1 },
      {
        key: 'applicant_name',
        value: overrides?.applicantName === undefined ? 'Harini E S, Divya K, Sandeep' : overrides.applicantName,
        confidence: overrides?.applicantConf ?? 85,
        evidence: 'Harini E S, Divya K, Sandeep',
        page: 1,
      },
      { key: 'tax_id', value: null, confidence: 0, evidence: null, page: 1 },
      { key: 'contact_email', value: null, confidence: 0, evidence: null, page: 1 },
      { key: 'declared_value', value: null, confidence: 0, evidence: null, page: 1 },
    ],
    missingFields: [],
    suspiciousValues: [] as Array<{ field: string; issue: string }>,
    summary: 'On-duty permission letter addressed to the HOD.',
  };
}

function educationalCertExtraction(overrides?: {
  title?: string;
  holderName?: string | null;
  issueDate?: string | null;
  issuer?: string;
  holderConf?: number;
}) {
  return {
    fields: [
      {
        key: 'certificate_title',
        value: overrides?.title ?? 'Bonafide Certificate',
        confidence: 97,
        evidence: overrides?.title ?? 'Bonafide Certificate',
        page: 1,
      },
      { key: 'certificate_number', value: null, confidence: 0, evidence: null, page: 1 },
      {
        key: 'issue_date',
        value: overrides?.issueDate === undefined ? '19/12/26' : overrides.issueDate,
        confidence: 96,
        evidence: '19/12/26',
        page: 1,
      },
      { key: 'expiry_date', value: null, confidence: 0, evidence: null, page: 1 },
      { key: 'status', value: 'Active', confidence: 95, evidence: 'Active', page: 1 },
      {
        key: 'holder_name',
        value: overrides?.holderName === undefined ? 'Arjun Kumar' : overrides.holderName,
        confidence: overrides?.holderConf ?? 86,
        evidence: 'Arjun Kumar',
        page: 1,
      },
      { key: 'qualification', value: 'B.E. Computer Science', confidence: 95, evidence: 'B.E. Computer Science', page: 1 },
      { key: 'registration_number', value: '727722EUCS001', confidence: 94, evidence: '727722EUCS001', page: 1 },
      {
        key: 'issuing_authority',
        value: overrides?.issuer ?? 'Sri Krishna College of Engineering and Technology',
        confidence: 96,
        evidence: 'College seal',
        page: 1,
      },
      { key: 'jurisdiction', value: 'Coimbatore', confidence: 92, evidence: 'Coimbatore', page: 1 },
      { key: 'verification_details', value: 'Principal Signature', confidence: 94, evidence: 'Signature', page: 1 },
    ],
    missingFields: [],
    suspiciousValues: [] as Array<{ field: string; issue: string }>,
    summary: 'Educational certificate issued by college.',
  };
}

beforeEach(async () => {
  await resetDatabase();
  classifyMock.mockReset();
  extractMock.mockReset();
});

describe('Date parser supports standard 2-digit and 4-digit academic dates', () => {
  it('accepts valid DD/MM/YY and rejects impossible calendar dates', () => {
    const parsed = parseDate('19/12/26');
    expect(parsed).not.toBeNull();
    expect(parsed?.getFullYear()).toBe(2026);
    expect(parsed?.getMonth()).toBe(11);
    expect(parsed?.getDate()).toBe(19);

    expect(parseDate('05-01-25')?.getFullYear()).toBe(2025);
    expect(parseDate('31/02/26')).toBeNull();
    expect(parseDate('32/13/26')).toBeNull();
    expect(parseDate('not-a-date')).toBeNull();
  });
});

describe('Human Verification Accept and Reject for college and school documents', () => {
  it('OD letter without form_number and with DD/MM/YY date can be Accepted and Rejected cleanly', async () => {
    const { token, user } = await registerAndLogin();
    classifyMock.mockResolvedValue({
      documentType: 'Form',
      vendor: 'Sri Krishna College of Engineering and Technology',
      documentNumber: null,
      confidence: 90,
      language: 'en',
      summary: 'Permission letter for on-duty',
      reasoning: 'Handwritten permission letter addressed to the HOD seeking on-duty approval.',
    });
    const od = odLetterExtraction();
    extractMock.mockResolvedValueOnce(od).mockResolvedValueOnce(od);

    const up1 = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Respected HOD Permission Letter for on-duty 19/12/26 Harini E S'), {
        filename: 'od letter.pdf',
        contentType: 'application/pdf',
      });
    const doc1 = up1.body.uploaded[0].document.id;
    await waitForJob(up1.body.uploaded[0].jobId);

    const queue = await request(app).get('/api/reviews').set(auth(token));
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0].documentId).toBe(doc1);
    expect(queue.body[0].canAccept).toBe(true);
    expect(queue.body[0].blockingReasons).toEqual([]);

    const accept = await request(app)
      .post(`/api/documents/${doc1}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Verified legitimate OD letter.' });
    expect(accept.status).toBe(200);
    expect(accept.body.finalized).toBe(true);
    expect(accept.body.workflowState).toBe('APPROVED');

    const docAfter = await request(app).get(`/api/documents/${doc1}`).set(auth(token));
    expect(docAfter.body.status).toBe('verified');
    expect(docAfter.body.workflowState).toBe('APPROVED');
    expect(docAfter.body.verificationDecision).toBe('accepted');

    const extAfter = await request(app).get(`/api/documents/${doc1}/extraction`).set(auth(token));
    expect(extAfter.body.workflowState).toBe('APPROVED');

    const closed = await prisma.reviewCase.findFirstOrThrow({ where: { documentId: doc1 } });
    expect(closed.status).toBe('accepted');
    expect(closed.reviewerId).toBe(user.id);
    expect(closed.reviewedAt).toBeTruthy();

    // Reject path on second OD letter
    extractMock.mockResolvedValueOnce(od).mockResolvedValueOnce(od);
    const up2 = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Respected HOD Permission Letter for on-duty 19/12/26 Sandeep'), {
        filename: 'od-reject.pdf',
        contentType: 'application/pdf',
      });
    const doc2 = up2.body.uploaded[0].document.id;
    await waitForJob(up2.body.uploaded[0].jobId);

    const reject = await request(app)
      .post(`/api/documents/${doc2}/review`)
      .set(auth(token))
      .send({ decision: 'rejected', comments: 'Missing HOD signature.' });
    expect(reject.status).toBe(200);
    expect(reject.body.workflowState).toBe('REJECTED');
  });

  it('OD letter missing required applicant_name or invalid date is still blocked from Accept', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValue({
      documentType: 'Form',
      vendor: 'College',
      documentNumber: null,
      confidence: 92,
      language: 'en',
      summary: 'OD permission letter',
    });
    const missingApplicant = odLetterExtraction({ applicantName: null, applicantConf: 0 });
    extractMock.mockResolvedValueOnce(missingApplicant);

    const up = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('On-duty permission letter to HOD 19/12/26'), {
        filename: 'od-missing-name.pdf',
        contentType: 'application/pdf',
      });
    const docId = up.body.uploaded[0].document.id;
    await waitForJob(up.body.uploaded[0].jobId);

    const res = await request(app)
      .post(`/api/documents/${docId}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Should fail' });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('Applicant name (missing)');

    const badDate = odLetterExtraction({ submissionDate: '32/13/26' });
    extractMock.mockResolvedValueOnce(badDate).mockResolvedValueOnce(badDate);
    const up2 = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('On-duty permission letter to HOD 32/13/26 Harini'), {
        filename: 'od-bad-date.pdf',
        contentType: 'application/pdf',
      });
    const docId2 = up2.body.uploaded[0].document.id;
    await waitForJob(up2.body.uploaded[0].jobId);

    const res2 = await request(app)
      .post(`/api/documents/${docId2}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Should fail' });
    expect(res2.status).toBe(409);
    expect(res2.body.error.message).toContain('Submission date (invalid)');
  });

  it('Bonafide certificate, college permission letter, and school certificate support Accept and Reject', async () => {
    const { token } = await registerAndLogin();

    const cases = [
      {
        name: 'bonafide-cert.pdf',
        type: 'Certificate' as const,
        extract: educationalCertExtraction({ title: 'Bonafide Certificate', issuer: 'Anna University' }),
        text: 'Bonafide Certificate This is to certify Arjun Kumar is a student of Anna University',
      },
      {
        name: 'college-permission.pdf',
        type: 'Form' as const,
        extract: odLetterExtraction({ formType: 'College Permission Letter' }),
        text: 'College Permission Letter addressed to Principal requesting attendance permission',
      },
      {
        name: 'school-cert.pdf',
        type: 'Certificate' as const,
        extract: educationalCertExtraction({ title: 'School Conduct Certificate', issuer: 'Model High School' }),
        text: 'School Certificate issued by Model High School to Arjun Kumar',
      },
    ];

    for (const c of cases) {
      classifyMock.mockResolvedValueOnce({
        documentType: c.type,
        vendor: 'Educational Institution',
        documentNumber: null,
        confidence: 95,
        language: 'en',
        summary: c.name,
      });
      extractMock.mockResolvedValueOnce(c.extract).mockResolvedValueOnce(c.extract);

      const up = await request(app)
        .post('/api/documents/upload')
        .set(auth(token))
        .attach('files', buildPdf(c.text), { filename: c.name, contentType: 'application/pdf' });
      const docId = up.body.uploaded[0].document.id;
      await waitForJob(up.body.uploaded[0].jobId);

      const queue = await request(app).get('/api/reviews').set(auth(token));
      const item = queue.body.find((r: { documentId: string }) => r.documentId === docId);
      expect(item?.canAccept).toBe(true);

      const accept = await request(app)
        .post(`/api/documents/${docId}/review`)
        .set(auth(token))
        .send({ decision: 'approved', comments: `Accepted ${c.name}` });
      expect(accept.status).toBe(200);
      expect(accept.body.finalized).toBe(true);
      expect(accept.body.workflowState).toBe('APPROVED');
    }

    // Reject path on a bonafide certificate
    classifyMock.mockResolvedValueOnce({
      documentType: 'Certificate',
      vendor: 'Anna University',
      documentNumber: null,
      confidence: 95,
      language: 'en',
      summary: 'Bonafide certificate',
    });
    const rejExtract = educationalCertExtraction({ title: 'Bonafide Certificate' });
    extractMock.mockResolvedValueOnce(rejExtract).mockResolvedValueOnce(rejExtract);
    const upRej = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('Bonafide Certificate Arjun Kumar Anna University'), {
        filename: 'bonafide-reject.pdf',
        contentType: 'application/pdf',
      });
    const docRej = upRej.body.uploaded[0].document.id;
    await waitForJob(upRej.body.uploaded[0].jobId);

    const reject = await request(app)
      .post(`/api/documents/${docRej}/review`)
      .set(auth(token))
      .send({ decision: 'rejected', comments: 'Stamp not legible.' });
    expect(reject.status).toBe(200);
    expect(reject.body.workflowState).toBe('REJECTED');
  });

  it('keeps strict required-field checks for standard commercial certificates and invoices', async () => {
    const { token } = await registerAndLogin();
    classifyMock.mockResolvedValueOnce({
      documentType: 'Certificate',
      vendor: 'ISO Accreditation Corp',
      documentNumber: null,
      confidence: 96,
      language: 'en',
      summary: 'ISO 9001 compliance certificate',
    });
    extractMock.mockResolvedValueOnce({
      fields: [
        { key: 'certificate_title', value: 'ISO 9001 Compliance Certificate', confidence: 97, evidence: null, page: 1 },
        { key: 'certificate_number', value: null, confidence: 0, evidence: null, page: 1 },
        { key: 'issue_date', value: '2026-08-05', confidence: 96, evidence: null, page: 1 },
        { key: 'holder_name', value: 'Acme Corp', confidence: 97, evidence: null, page: 1 },
        { key: 'issuing_authority', value: 'ISO Corp', confidence: 96, evidence: null, page: 1 },
      ],
      missingFields: ['certificate_number'],
      suspiciousValues: [],
      summary: 'Commercial ISO certificate.',
    });

    const up = await request(app)
      .post('/api/documents/upload')
      .set(auth(token))
      .attach('files', buildPdf('ISO 9001 Compliance Certificate awarded to Acme Corp'), {
        filename: 'iso-missing-num.pdf',
        contentType: 'application/pdf',
      });
    const docId = up.body.uploaded[0].document.id;
    await waitForJob(up.body.uploaded[0].jobId);

    const res = await request(app)
      .post(`/api/documents/${docId}/review`)
      .set(auth(token))
      .send({ decision: 'approved', comments: 'Try bypass' });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('Certificate number (missing)');
  });
});
