import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';

const emptyToUndefined = (value: unknown) => (value === '' || value === undefined ? undefined : value);
const optionalNumber = (fallback: number) =>
  z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(fallback));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: optionalNumber(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  GEMINI_API_KEY: z.string().optional().default(''),
  // Primary and fallback Gemini models (verified against models.list() & generateContent).
  GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  GEMINI_FALLBACK_MODEL: z.string().optional().default('gemini-3-flash-preview'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  FRONTEND_URL: z.string().default('http://127.0.0.1:5173'),
  UPLOAD_DIR: z.string().default('uploads'),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().positive().default(10),
  TEST_DATABASE_URL: z.string().optional(),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  GEMINI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  IMAGE_BLUR_THRESHOLD: z.coerce.number().positive().default(80),
  IMAGE_MIN_WIDTH: z.coerce.number().int().positive().default(350),
  IMAGE_MIN_HEIGHT: z.coerce.number().int().positive().default(350),
  IMAGE_MIN_CONTRAST: z.coerce.number().positive().default(20),
  PYTHON_BIN: z.string().min(1).default('python'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  // Fail fast on invalid environment configuration.
  throw new Error(`Invalid environment configuration:\n${issues.join('\n')}`);
}

const raw = parsed.data;

export const env = {
  ...raw,
  uploadDir: path.isAbsolute(raw.UPLOAD_DIR)
    ? raw.UPLOAD_DIR
    : path.resolve(process.cwd(), raw.UPLOAD_DIR),
  geminiConfigured: raw.GEMINI_API_KEY.trim().length > 0,
};

if (!env.geminiConfigured) {
  // Do not crash: the rest of the platform works and the UI shows AI as not configured.
  console.warn('[env] GEMINI_API_KEY is not set. AI extraction jobs will fail until it is configured.');
}
