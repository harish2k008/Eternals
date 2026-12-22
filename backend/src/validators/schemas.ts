import { z } from 'zod';
import { DOCUMENT_TYPES } from '../config/extractionSchemas.js';

export const documentTypeEnum = z.enum(DOCUMENT_TYPES);

export const registerSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required').max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

export const idParamSchema = z.object({
  id: z.string().uuid('Invalid identifier'),
});

export const listDocumentsQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  type: documentTypeEnum.optional(),
  status: z.enum(['verified', 'pending_review', 'failed', 'processing']).optional(),
  verification: z.enum(['passed', 'flagged', 'mismatch', 'failed', 'pending']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  sortBy: z.enum(['name', 'type', 'uploadedAt', 'sizeBytes', 'status', 'verification']).default('uploadedAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});

export const patchDocumentCategorySchema = z.object({
  documentType: documentTypeEnum,
  reason: z.string().trim().max(500).optional(),
  reprocess: z.boolean().optional(),
});

export const patchFieldSchema = z.object({
  fieldId: z.string().trim().min(1).max(80),
  value: z.string().max(2000).nullable(),
});

export const reviewDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  comments: z.string().trim().max(2000).default(''),
});

export const approveFieldSchema = z.object({
  comments: z.string().trim().max(2000).optional().default(''),
});

export const correctFieldSchema = z.object({
  value: z.string().max(2000).nullable(),
  reason: z.string().trim().min(1, 'Correction reason is required').max(1000),
});

export const fieldParamSchema = z.object({
  id: z.string().uuid('Invalid identifier'),
  fieldId: z.string().trim().min(1).max(80),
});

export const exportDocumentsSchema = z.object({
  ids: z.array(z.string().uuid('Invalid document identifier')).min(1, 'Select at least one document').max(100),
  format: z.enum(['csv', 'xlsx']).default('xlsx'),
});

export const compareQuerySchema = z.object({
  ids: z.string().trim().min(1).max(400),
});

export const listJobsQuerySchema = z.object({
  status: z.enum(['queued', 'processing', 'completed', 'failed']).optional(),
  documentId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const analyticsQuerySchema = z.object({
  range: z.enum(['7d', '30d', '90d', '6m', 'all']).optional(),
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  type: documentTypeEnum.optional(),
  status: z.enum(['all', 'verified', 'pending_review', 'rejected', 'failed', 'processing']).optional(),
});

export const settingsPatchSchema = z
  .object({
    profile: z
      .object({
        fullName: z.string().trim().min(1).max(120).optional(),
        email: z.string().trim().toLowerCase().email().optional(),
        role: z.string().trim().max(120).optional(),
        department: z.string().trim().max(120).optional(),
        timezone: z.string().trim().max(80).optional(),
        language: z.string().trim().max(40).optional(),
      })
      .partial()
      .optional(),
    processing: z
      .object({
        autoClassify: z.boolean().optional(),
        targetedRetry: z.boolean().optional(),
        requireSensitiveApproval: z.boolean().optional(),
        sensitivityPolicy: z
          .object({
            low: z.enum(['auto_if_valid', 'human_review']).optional(),
            medium: z.enum(['auto_if_valid', 'human_review']).optional(),
            high: z.enum(['auto_if_valid', 'human_review']).optional(),
          })
          .partial()
          .optional(),
        confidenceThreshold: z.number().min(50).max(100).optional(),
        retryAttempts: z.number().int().min(0).max(5).optional(),
        ocrLanguage: z.string().max(40).optional(),
        duplicateSensitivity: z.enum(['low', 'medium', 'high']).optional(),
        maxConcurrency: z.number().int().min(1).max(10).optional(),
      })
      .partial()
      .optional(),
    documents: z
      .object({
        enabledTypes: z.record(z.boolean()).optional(),
        maxFileSizeMb: z.number().min(1).max(100).optional(),
        outputFormat: z.enum(['structured-json', 'key-value', 'custom-schema']).optional(),
        dateFormat: z.enum(['MMM DD, YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD']).optional(),
        redactPii: z.boolean().optional(),
      })
      .partial()
      .optional(),
    notifications: z
      .object({
        channels: z.object({ email: z.boolean().optional(), inApp: z.boolean().optional() }).partial().optional(),
        events: z
          .object({
            reviewAssigned: z.boolean().optional(),
            validationFailed: z.boolean().optional(),
            duplicateDetected: z.boolean().optional(),
            processingComplete: z.boolean().optional(),
            weeklyDigest: z.boolean().optional(),
          })
          .partial()
          .optional(),
      })
      .partial()
      .optional(),
    security: z
      .object({
        twoFactor: z.boolean().optional(),
        sessionTimeout: z.number().int().min(5).max(1440).optional(),
        apiAccess: z.boolean().optional(),
        loginAlerts: z.boolean().optional(),
      })
      .partial()
      .optional(),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
