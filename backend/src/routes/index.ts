import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { authLimiter, uploadLimiter } from '../middleware/rateLimit.js';
import { uploadMany, requireFiles } from '../middleware/upload.js';
import * as auth from '../controllers/auth.controller.js';
import * as docs from '../controllers/documents.controller.js';
import * as domain from '../controllers/domain.controller.js';
import {
  approveFieldSchema,
  changePasswordSchema,
  compareQuerySchema,
  correctFieldSchema,
  fieldParamSchema,
  idParamSchema,
  listDocumentsQuerySchema,
  listJobsQuerySchema,
  loginSchema,
  patchDocumentCategorySchema,
  patchFieldSchema,
  registerSchema,
  reviewDecisionSchema,
  settingsPatchSchema,
} from '../validators/schemas.js';

// ---- Auth ----
export const authRouter = Router();
authRouter.post('/register', authLimiter, validate({ body: registerSchema }), auth.register);
authRouter.post('/login', authLimiter, validate({ body: loginSchema }), auth.login);
authRouter.get('/me', requireAuth, auth.me);
authRouter.post('/change-password', requireAuth, validate({ body: changePasswordSchema }), auth.changePassword);

// ---- Documents ----
export const documentsRouter = Router();
documentsRouter.use(requireAuth);
documentsRouter.post('/upload', uploadLimiter, uploadMany('files'), requireFiles, docs.uploadDocuments);
documentsRouter.get('/', validate({ query: listDocumentsQuerySchema }), docs.listDocuments);
documentsRouter.get('/all', docs.listAllDocuments);
documentsRouter.get('/:id', validate({ params: idParamSchema }), docs.getDocument);
documentsRouter.patch(
  '/:id/category',
  validate({ params: idParamSchema, body: patchDocumentCategorySchema }),
  docs.patchDocumentCategory,
);
documentsRouter.delete('/:id', validate({ params: idParamSchema }), docs.deleteDocument);
documentsRouter.get('/:id/download', validate({ params: idParamSchema }), docs.downloadDocument);
documentsRouter.post('/:id/extract', validate({ params: idParamSchema }), docs.extractDocument);
documentsRouter.get('/:id/extraction', validate({ params: idParamSchema }), docs.getExtraction);
documentsRouter.get('/:id/extraction/history', validate({ params: idParamSchema }), docs.getExtractionHistory);
documentsRouter.patch(
  '/:id/extraction/fields',
  validate({ params: idParamSchema, body: patchFieldSchema }),
  docs.patchExtractionField,
);
documentsRouter.post('/:id/validate', validate({ params: idParamSchema }), docs.runValidation);
documentsRouter.get('/:id/validation', validate({ params: idParamSchema }), docs.getValidation);
documentsRouter.post('/:id/review', validate({ params: idParamSchema, body: reviewDecisionSchema }), domain.submitReview);
documentsRouter.post(
  '/:id/review/fields/:fieldId/approve',
  validate({ params: fieldParamSchema, body: approveFieldSchema }),
  domain.approveReviewField,
);
documentsRouter.post(
  '/:id/review/fields/:fieldId/correct',
  validate({ params: fieldParamSchema, body: correctFieldSchema }),
  domain.correctReviewField,
);
documentsRouter.post('/:id/review/finalize', validate({ params: idParamSchema }), domain.finalizeReview);
documentsRouter.get('/:id/pipeline', validate({ params: idParamSchema }), domain.getDocumentPipeline);

// ---- Activities ----
export const activitiesRouter = Router();
activitiesRouter.use(requireAuth);
activitiesRouter.get('/', docs.listActivitiesHandler);

// ---- Reviews ----
export const reviewsRouter = Router();
reviewsRouter.use(requireAuth);
reviewsRouter.get('/', domain.listReviews);
reviewsRouter.get('/decisions', domain.listReviewDecisions);
reviewsRouter.post('/:id/decision', validate({ params: idParamSchema, body: reviewDecisionSchema }), domain.submitReview);

// ---- Pipeline ----
export const pipelineRouter = Router();
pipelineRouter.use(requireAuth);
pipelineRouter.get('/jobs', validate({ query: listJobsQuerySchema }), domain.listJobs);
pipelineRouter.get('/jobs/:id', validate({ params: idParamSchema }), domain.getJob);
pipelineRouter.post('/jobs/:id/retry', validate({ params: idParamSchema }), domain.retryJob);

// ---- Validation ----
export const validationRouter = Router();
validationRouter.use(requireAuth);
validationRouter.get('/candidates', domain.comparisonCandidates);
validationRouter.get('/compare', validate({ query: compareQuerySchema }), domain.compare);

// ---- Analytics ----
export const analyticsRouter = Router();
analyticsRouter.use(requireAuth);
analyticsRouter.get('/overview', domain.analyticsOverview);
analyticsRouter.get('/trends', domain.analyticsTrends);
analyticsRouter.get('/summary', domain.analyticsOverview);

// ---- Settings ----
export const settingsRouter = Router();
settingsRouter.use(requireAuth);
settingsRouter.get('/', domain.getSettings);
settingsRouter.patch('/', validate({ body: settingsPatchSchema }), domain.patchSettings);
settingsRouter.get('/ai-status', domain.getAiStatus);
