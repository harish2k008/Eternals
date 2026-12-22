import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { logger } from '../utils/logger.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.resolve(__dirname, '../../scripts/preprocess_image.py');

export interface PreprocessedImageResult {
  buffer: Buffer;
  mimeType: string;
  steps: string[];
  usedPreprocessedCopy: boolean;
}

/**
 * Create a temporary handwriting-safe preprocessed copy of an image for recognition.
 * NEVER modifies or deletes the original uploaded image on disk.
 * Falls back transparently to the original bytes if Python/OpenCV is unavailable.
 */
export async function preprocessImageForRecognition(
  originalFilePath: string,
  originalBuffer: Buffer,
  originalMimeType: string,
): Promise<PreprocessedImageResult> {
  let tmpDir: string | null = null;
  try {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eternals-prep-'));
    const outPath = path.join(tmpDir, 'enhanced.png');
    const pythonCmd = process.env.PYTHON_BIN || 'python';
    const { stdout } = await execFileAsync(pythonCmd, [SCRIPT_PATH, originalFilePath, outPath], {
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    });
    const parsed = JSON.parse(stdout.trim()) as {
      ok?: boolean;
      steps?: string[];
      error?: string;
    };
    if (!parsed.ok) {
      return { buffer: originalBuffer, mimeType: originalMimeType, steps: [], usedPreprocessedCopy: false };
    }
    const enhanced = await fs.readFile(outPath);
    if (enhanced.length === 0) {
      return { buffer: originalBuffer, mimeType: originalMimeType, steps: [], usedPreprocessedCopy: false };
    }
    return {
      buffer: enhanced,
      mimeType: 'image/png',
      steps: Array.isArray(parsed.steps) ? parsed.steps : [],
      usedPreprocessedCopy: (parsed.steps?.length ?? 0) > 0,
    };
  } catch (error) {
    logger.warn('Image preprocessing skipped; using original image bytes', {
      message: error instanceof Error ? error.message : String(error),
    });
    return { buffer: originalBuffer, mimeType: originalMimeType, steps: [], usedPreprocessedCopy: false };
  } finally {
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
