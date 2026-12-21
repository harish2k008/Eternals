import { beforeEach, describe, expect, it, vi } from 'vitest';

const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent };
  },
  Type: {
    OBJECT: 'OBJECT',
    STRING: 'STRING',
    NUMBER: 'NUMBER',
    INTEGER: 'INTEGER',
    ARRAY: 'ARRAY',
  },
}));

import { classifyDocument, extractDocument } from '../src/services/gemini.service.js';

function okClassificationJson(docType = 'Invoice', vendor = 'Northwind Supply Co.') {
  return {
    text: JSON.stringify({
      documentType: docType,
      vendor,
      documentNumber: 'INV-2026-0001',
      confidence: 97.5,
      language: 'en',
      summary: 'Tax invoice from Northwind.',
      reasoning: 'Contains invoice heading, invoice number, subtotal, and total.',
    }),
  };
}

describe('Gemini service — model fallback, retries and observability', () => {
  beforeEach(() => {
    generateContent.mockReset();
  });

  it('succeeds on the primary model and returns full execution metadata', async () => {
    generateContent.mockResolvedValueOnce(okClassificationJson());
    const result = await classifyDocument({ text: 'Invoice INV-2026-0001 Northwind Supply Co.' });
    expect(result.documentType).toBe('Invoice');
    expect(result.vendor).toBe('Northwind Supply Co.');
    expect(result.meta).toMatchObject({
      primaryModel: 'gemini-test-model',
      fallbackModel: 'gemini-fallback-test-model',
      modelUsed: 'gemini-test-model',
      fallbackUsed: false,
      attempts: 1,
      retryDurationMs: 0,
      finalOutcome: 'success',
    });
    expect(generateContent).toHaveBeenCalledTimes(1);
    const call = generateContent.mock.calls[0][0];
    expect(call.model).toBe('gemini-test-model');
    expect(call.config.httpOptions.retryOptions).toEqual({ attempts: 1 });
  });

  it('falls back to the configured fallback model on primary 503 with identical payload and records modelUsed', async () => {
    const unavailable = Object.assign(
      new Error('{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'),
      { status: 503 },
    );
    generateContent
      .mockRejectedValueOnce(unavailable)
      .mockRejectedValueOnce(unavailable)
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValueOnce({
        text: JSON.stringify({
          fields: [{ key: 'invoice_number', value: 'INV-503', confidence: 98, evidence: 'INV-503', page: 1 }],
          missingFields: [],
          suspiciousValues: [],
          summary: 'Extracted via fallback model',
        }),
      });

    const onRetry = vi.fn();
    const result = await extractDocument({
      documentType: 'Invoice',
      text: 'Invoice INV-503',
      extraInstruction: 'Focus on invoice_number',
      onRetry,
    });

    expect(generateContent).toHaveBeenCalledTimes(4);
    expect(generateContent.mock.calls[0][0].model).toBe('gemini-test-model');
    expect(generateContent.mock.calls[2][0].model).toBe('gemini-test-model');
    const fallbackCall = generateContent.mock.calls[3][0];
    expect(fallbackCall.model).toBe('gemini-fallback-test-model');
    // Identical prompt, schema, and systemInstruction sent to fallback.
    expect(fallbackCall.contents).toEqual(generateContent.mock.calls[0][0].contents);
    expect(fallbackCall.config.responseSchema).toEqual(generateContent.mock.calls[0][0].config.responseSchema);
    expect(fallbackCall.config.systemInstruction).toEqual(generateContent.mock.calls[0][0].config.systemInstruction);

    expect(result.fields.find((f) => f.key === 'invoice_number')?.value).toBe('INV-503');
    expect(result.meta).toMatchObject({
      primaryModel: 'gemini-test-model',
      fallbackModel: 'gemini-fallback-test-model',
      modelUsed: 'gemini-fallback-test-model',
      fallbackUsed: true,
      attempts: 4,
      finalOutcome: 'fallback_success',
      responseStatus: 200,
      extractionMethod: 'ai',
      recoveredFromErrorCode: 'AI_SERVICE_UNAVAILABLE',
      recoveredFromHttpStatus: 503,
    });
    expect(result.meta!.retryDurationMs).toBeGreaterThan(0);
    expect(onRetry.mock.calls.some(([e]) => e.switchedToFallback === true && e.model === 'gemini-fallback-test-model')).toBe(true);
  });

  it('reports both models unavailable when primary and fallback return 503', async () => {
    const unavailable = Object.assign(
      new Error('{"error":{"code":503,"message":"High demand","status":"UNAVAILABLE"}}'),
      { status: 503 },
    );
    generateContent.mockRejectedValue(unavailable);

    await expect(classifyDocument({ text: 'Invoice 123' })).rejects.toMatchObject({
      code: 'AI_SERVICE_UNAVAILABLE',
      status: 503,
      message: expect.stringContaining('Both primary model'),
      details: expect.objectContaining({
        primaryModel: 'gemini-test-model',
        fallbackModel: 'gemini-fallback-test-model',
        modelUsed: 'gemini-fallback-test-model',
        fallbackUsed: true,
        httpStatus: 503,
        errorCategory: 'AI_SERVICE_UNAVAILABLE',
        attempts: 6,
        finalOutcome: 'failed',
      }),
    });
    expect(generateContent).toHaveBeenCalledTimes(6);
  });

  it('sends valid PNG inlineData payload to Gemini for image classification', async () => {
    generateContent.mockResolvedValueOnce(okClassificationJson('Invoice', 'Acme Corp'));
    const sampleBase64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');
    const result = await classifyDocument({
      text: '',
      attachment: { mimeType: 'image/png', dataBase64: sampleBase64 },
    });
    expect(result.documentType).toBe('Invoice');
    const parts = generateContent.mock.calls[0][0].contents[0].parts;
    expect(parts).toEqual([{ inlineData: { mimeType: 'image/png', data: sampleBase64 } }]);
  });

  it('rejects unsupported MIME types and empty payloads before calling Gemini', async () => {
    await expect(
      classifyDocument({ text: '', attachment: { mimeType: 'text/plain', dataBase64: 'aGVsbG8=' } }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_DOCUMENT_FORMAT' });
    await expect(
      classifyDocument({ text: '', attachment: { mimeType: 'image/png', dataBase64: '   ' } }),
    ).rejects.toMatchObject({ code: 'AI_INVALID_REQUEST' });
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('returns null values for fields the model omitted and filters unknown keys', async () => {
    generateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        fields: [
          { key: 'invoice_number', value: 'INV-1', confidence: 99, evidence: 'Invoice INV-1', page: 1 },
          { key: 'invented_field', value: 'nope', confidence: 99, evidence: null, page: 1 },
        ],
        missingFields: [],
        suspiciousValues: [],
        summary: 'Invoice',
      }),
    });
    const result = await extractDocument({ documentType: 'Invoice', text: 'Invoice INV-1' });
    expect(result.fields.find((field) => field.key === 'invoice_number')?.value).toBe('INV-1');
    expect(result.fields.some((field) => field.key === 'invented_field')).toBe(false);
    expect(result.fields.find((field) => field.key === 'vendor_name')?.value).toBeNull();
    expect(result.missingFields).toContain('vendor_name');
  });

  it('handles malformed JSON without retrying or switching models', async () => {
    generateContent.mockResolvedValueOnce({ text: 'this is not json' });
    await expect(extractDocument({ documentType: 'Invoice', text: 'x' })).rejects.toMatchObject({
      code: 'AI_REQUEST_FAILED',
      details: expect.objectContaining({ subcode: 'MALFORMED_JSON', fallbackUsed: false, attempts: 1 }),
    });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it('does not retry or switch models on invalid API key errors', async () => {
    generateContent.mockRejectedValueOnce(
      Object.assign(new Error('API key not valid. Please pass a valid API key.'), { status: 400 }),
    );
    await expect(classifyDocument({ text: 'Invoice 123' })).rejects.toMatchObject({
      code: 'AI_INVALID_KEY',
      details: expect.objectContaining({ fallbackUsed: false, attempts: 1, errorCategory: 'AI_INVALID_KEY' }),
    });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it('does not retry or switch models on 404 model unavailable errors', async () => {
    generateContent.mockRejectedValueOnce(
      Object.assign(new Error('models/gemini-2.0-flash is no longer available'), { status: 404 }),
    );
    await expect(classifyDocument({ text: 'Invoice 123' })).rejects.toMatchObject({
      code: 'AI_MODEL_UNAVAILABLE',
      details: expect.objectContaining({ fallbackUsed: false, attempts: 1 }),
    });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it('retries and falls back on HTTP 504 DEADLINE_EXCEEDED and reports AI_TIMEOUT if both fail', async () => {
    generateContent.mockRejectedValue(
      Object.assign(
        new Error('{"error":{"code":504,"message":"Deadline expired before operation could complete.","status":"DEADLINE_EXCEEDED"}}'),
        { status: 504 },
      ),
    );
    const onRetry = vi.fn();
    await expect(classifyDocument({ text: 'Invoice 123', onRetry })).rejects.toMatchObject({
      code: 'AI_TIMEOUT',
      status: 504,
      details: expect.objectContaining({
        httpStatus: 504,
        attempts: 6,
        fallbackUsed: true,
        errorCategory: 'AI_TIMEOUT',
        finalOutcome: 'failed',
      }),
    });
    expect(generateContent).toHaveBeenCalledTimes(6);
    expect(onRetry.mock.calls.some(([e]) => e.switchedToFallback === true)).toBe(true);
  });

  it('respects Retry-After on transient 429 rate limits and succeeds on retry', async () => {
    const onRetry = vi.fn();
    generateContent
      .mockRejectedValueOnce(
        Object.assign(new Error('Rate limit exceeded. retry in 0.05s'), { status: 429 }),
      )
      .mockResolvedValueOnce(okClassificationJson('Form', 'Gov Agency'));
    const result = await classifyDocument({ text: 'Application form', onRetry });
    expect(result.documentType).toBe('Form');
    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry.mock.calls[0][0]).toMatchObject({
      attempt: 1,
      code: 'AI_QUOTA_EXCEEDED',
      httpStatus: 429,
      delayMs: 50,
    });
  });

  it('returns AI_QUOTA_EXCEEDED after exhausting primary and fallback on persistent 429', async () => {
    generateContent.mockRejectedValue(
      Object.assign(new Error('Quota exceeded / RESOURCE_EXHAUSTED retry in 0.02s'), { status: 429 }),
    );
    await expect(classifyDocument({ text: 'Invoice 123' })).rejects.toMatchObject({
      code: 'AI_QUOTA_EXCEEDED',
      status: 429,
      details: expect.objectContaining({ fallbackUsed: true, attempts: 6, errorCategory: 'AI_QUOTA_EXCEEDED' }),
    });
    expect(generateContent).toHaveBeenCalledTimes(6);
  });

  it('classifies empty Gemini responses with EMPTY_RESPONSE without retrying or switching models', async () => {
    generateContent.mockResolvedValueOnce({ text: '   ' });
    await expect(classifyDocument({ text: 'Invoice 123' })).rejects.toMatchObject({
      code: 'AI_REQUEST_FAILED',
      details: expect.objectContaining({ subcode: 'EMPTY_RESPONSE', fallbackUsed: false }),
    });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it('sanitizes NUL bytes and lone surrogates from Gemini classification outputs', async () => {
    generateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        documentType: 'Certificate',
        vendor: 'SKCET\u0000 Institute',
        documentNumber: 'CERT\uD800-1',
        confidence: 95,
        language: 'en',
        summary: 'Bad\u0000 summary',
        reasoning: 'Reason\uDC00 text',
      }),
    });
    const cls = await classifyDocument({ text: 'Certificate' });
    expect(cls.vendor).toBe('SKCET Institute');
    expect(cls.documentNumber).toBe('CERT-1');
    expect(cls.summary).toBe('Bad summary');
    expect(cls.reasoning).toBe('Reason text');
  });
});
