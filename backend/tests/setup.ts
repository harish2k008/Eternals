import 'dotenv/config';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://postgres:postgres@127.0.0.1:5432/eternals_test?schema=public';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough';
process.env.JWT_EXPIRES_IN = '1h';
process.env.GEMINI_API_KEY = 'test-gemini-key';
process.env.GEMINI_MODEL = 'gemini-test-model';
process.env.GEMINI_FALLBACK_MODEL = 'gemini-fallback-test-model';
process.env.FRONTEND_URL = 'http://127.0.0.1:5173';
process.env.UPLOAD_DIR = path.join(os.tmpdir(), 'eternals-test-uploads');
process.env.MAX_UPLOAD_SIZE_MB = '10';
