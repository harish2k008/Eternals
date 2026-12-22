import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import type { ImageQualityReport } from '../types/index.js';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCRIPT_PATH = path.resolve(__dirname, '../../scripts/image_quality.py');

export interface ImageQualityThresholds {
  blurThreshold?: number;
  minWidth?: number;
  minHeight?: number;
  minContrast?: number;
}

/**
 * Inspect an uploaded image file with OpenCV (Laplacian variance blur detection, resolution,
 * contrast/readability, partial occlusion, and EXIF orientation metadata).
 * Never rejects uploads or modifies the original image; flags uncertain images for Human Verification.
 */
export async function analyzeImageQuality(
  filePath: string,
  thresholds: ImageQualityThresholds = {},
): Promise<ImageQualityReport> {
  const blurThreshold = thresholds.blurThreshold ?? env.IMAGE_BLUR_THRESHOLD;
  const minWidth = thresholds.minWidth ?? env.IMAGE_MIN_WIDTH;
  const minHeight = thresholds.minHeight ?? env.IMAGE_MIN_HEIGHT;
  const minContrast = thresholds.minContrast ?? env.IMAGE_MIN_CONTRAST;

  try {
    const { stdout } = await execFileAsync(
      env.PYTHON_BIN,
      [
        SCRIPT_PATH,
        filePath,
        String(blurThreshold),
        String(minWidth),
        String(minHeight),
        String(minContrast),
      ],
      { timeout: 15_000, maxBuffer: 1024 * 1024 },
    );
    const parsed = JSON.parse(stdout.trim()) as ImageQualityReport;
    return {
      status: parsed.status ?? 'good',
      needsReview: Boolean(parsed.needsReview),
      blurScore: typeof parsed.blurScore === 'number' ? parsed.blurScore : 0,
      width: typeof parsed.width === 'number' ? parsed.width : 0,
      height: typeof parsed.height === 'number' ? parsed.height : 0,
      contrastStd: typeof parsed.contrastStd === 'number' ? parsed.contrastStd : 0,
      meanBrightness: typeof parsed.meanBrightness === 'number' ? parsed.meanBrightness : 0,
      obscuredRatio: typeof parsed.obscuredRatio === 'number' ? parsed.obscuredRatio : 0,
      orientation: parsed.orientation ?? null,
      blurThreshold: parsed.blurThreshold ?? blurThreshold,
      issues: Array.isArray(parsed.issues) ? parsed.issues : [],
      summary:
        parsed.summary ||
        (parsed.needsReview
          ? 'Image quality is insufficient for reliable extraction.'
          : 'Image quality checks passed.'),
    };
  } catch (error) {
    logger.warn('OpenCV image quality analysis unavailable; skipping automated blur check', {
      message: error instanceof Error ? error.message : String(error),
    });
    return {
      status: 'skipped',
      needsReview: false,
      blurScore: null,
      width: null,
      height: null,
      contrastStd: null,
      meanBrightness: null,
      obscuredRatio: null,
      orientation: null,
      blurThreshold,
      issues: [],
      summary: 'Image quality inspection could not run in this environment; proceeding with OCR.',
    };
  }
}
