import type { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { badRequest } from '../utils/errors.js';
import * as reviewService from '../services/review.service.js';
import * as pipelineService from '../services/pipeline.service.js';
import * as analyticsService from '../services/analytics.service.js';
import * as settingsService from '../services/settings.service.js';
import * as comparisonService from '../services/comparison.service.js';
import type { AppSettingsShape } from '../config/defaultSettings.js';

// ---- Reviews ----
export const listReviews = asyncHandler(async (req: Request, res: Response) => {
  const cases = await reviewService.listReviewCases(req.user!);
  res.json(cases);
});

export const listReviewDecisions = asyncHandler(async (req: Request, res: Response) => {
  const result = await reviewService.listDecisions(req.user!.id);
  res.json(result);
});

export const submitReview = asyncHandler(async (req: Request, res: Response) => {
  const { decision, comments } = req.body as { decision: 'approved' | 'rejected'; comments: string };
  const result = await reviewService.submitReview(req.user!, req.params.id, decision, comments ?? '');
  res.json(result);
});

export const approveReviewField = asyncHandler(async (req: Request, res: Response) => {
  const { comments } = req.body as { comments?: string };
  const result = await reviewService.approveFieldReview(
    req.user!,
    req.params.id,
    req.params.fieldId,
    comments ?? '',
  );
  res.json(result);
});

export const correctReviewField = asyncHandler(async (req: Request, res: Response) => {
  const { value, reason } = req.body as { value: string | null; reason: string };
  const result = await reviewService.correctFieldReview(
    req.user!,
    req.params.id,
    req.params.fieldId,
    value,
    reason,
  );
  res.json(result);
});

export const finalizeReview = asyncHandler(async (req: Request, res: Response) => {
  const result = await reviewService.runFinalVerification(req.user!, req.params.id);
  res.json(result);
});

// ---- Pipeline ----
export const listJobs = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as { status?: string; documentId?: string; page: number; pageSize: number };
  const result = await pipelineService.listJobs(req.user!.id, query);
  res.json(result);
});

export const getJob = asyncHandler(async (req: Request, res: Response) => {
  const result = await pipelineService.getJob(req.user!.id, req.params.id);
  res.json(result);
});

export const retryJob = asyncHandler(async (req: Request, res: Response) => {
  const job = await pipelineService.retryJob(req.params.id, req.user!.id);
  res.status(202).json({ job: pipelineService.serializeJob(job) });
});

export const getDocumentPipeline = asyncHandler(async (req: Request, res: Response) => {
  const result = await pipelineService.getLatestJobForDocument(req.user!.id, req.params.id);
  res.json(result);
});

// ---- Validation & comparison ----
export const comparisonCandidates = asyncHandler(async (req: Request, res: Response) => {
  const result = await comparisonService.getComparisonCandidates(req.user!);
  res.json(result);
});

export const compare = asyncHandler(async (req: Request, res: Response) => {
  const raw = String((req.query as { ids?: string }).ids ?? '');
  const ids = raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  if (ids.length < 2) throw badRequest('Select at least two documents to compare.');
  if (ids.length > 4) throw badRequest('You can compare up to four documents at once.');
  const result = await comparisonService.compareDocuments(req.user!, ids);
  res.json(result);
});

// ---- Analytics ----
export const analyticsOverview = asyncHandler(async (req: Request, res: Response) => {
  const filter = req.query as unknown as analyticsService.AnalyticsFilter;
  const result = await analyticsService.getAnalyticsOverview(req.user!.id, filter);
  res.json(result);
});

export const analyticsTrends = asyncHandler(async (req: Request, res: Response) => {
  const filter = req.query as unknown as analyticsService.AnalyticsFilter;
  const result = await analyticsService.getAnalyticsTrends(req.user!.id, filter);
  res.json(result);
});

// ---- Settings ----
export const getSettings = asyncHandler(async (req: Request, res: Response) => {
  const settings = await settingsService.getSettings(req.user!.id);
  res.json(settings);
});

export const patchSettings = asyncHandler(async (req: Request, res: Response) => {
  const settings = await settingsService.updateSettings(req.user!, req.body as Partial<AppSettingsShape>);
  res.json(settings);
});

export const getAiStatus = asyncHandler(async (_req: Request, res: Response) => {
  res.json(settingsService.getAiStatus());
});

export const getSecuritySummary = asyncHandler(async (req: Request, res: Response) => {
  const summary = await settingsService.getSecuritySummary(req.user!.id);
  res.json(summary);
});
