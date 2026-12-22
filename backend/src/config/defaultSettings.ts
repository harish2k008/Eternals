import {
  DEFAULT_SENSITIVITY_POLICY,
  type DocumentTypeName,
  type SensitivityPolicy,
} from './extractionSchemas.js';

export interface AppSettingsShape {
  profile: {
    fullName: string;
    email: string;
    role: string;
    department: string;
    timezone: string;
    language: string;
  };
  processing: {
    autoClassify: boolean;
    targetedRetry: boolean;
    requireSensitiveApproval: boolean;
    sensitivityPolicy: SensitivityPolicy;
    confidenceThreshold: number;
    retryAttempts: number;
    ocrLanguage: string;
    duplicateSensitivity: 'low' | 'medium' | 'high';
    maxConcurrency: number;
  };
  documents: {
    enabledTypes: Record<DocumentTypeName, boolean>;
    maxFileSizeMb: number;
    outputFormat: 'structured-json' | 'key-value' | 'custom-schema';
    dateFormat: 'MMM DD, YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD';
    redactPii: boolean;
  };
  notifications: {
    channels: { email: boolean; inApp: boolean };
    events: {
      reviewAssigned: boolean;
      validationFailed: boolean;
      duplicateDetected: boolean;
      processingComplete: boolean;
      weeklyDigest: boolean;
    };
  };
  security: {
    twoFactor: boolean;
    sessionTimeout: number;
    apiAccess: boolean;
    loginAlerts: boolean;
  };
}

export function defaultSettings(user: { fullName: string; email: string; role: string }): AppSettingsShape {
  return {
    profile: {
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      department: 'Operations & Compliance',
      timezone: 'UTC',
      language: 'English (US)',
    },
    processing: {
      autoClassify: true,
      targetedRetry: true,
      requireSensitiveApproval: true,
      sensitivityPolicy: { ...DEFAULT_SENSITIVITY_POLICY },
      confidenceThreshold: 92,
      retryAttempts: 2,
      ocrLanguage: 'English (US)',
      duplicateSensitivity: 'medium',
      maxConcurrency: 4,
    },
    documents: {
      enabledTypes: {
        Invoice: true,
        Receipt: true,
        Certificate: true,
        'Identity Document': true,
        Contract: true,
        'Purchase Order': true,
        'Bank Statement': true,
        'Resume / CV': true,
        Form: true,
        Report: true,
        Other: true,
      },
      maxFileSizeMb: 10,
      outputFormat: 'structured-json',
      dateFormat: 'MMM DD, YYYY',
      redactPii: true,
    },
    notifications: {
      channels: { email: true, inApp: true },
      events: {
        reviewAssigned: true,
        validationFailed: true,
        duplicateDetected: true,
        processingComplete: false,
        weeklyDigest: true,
      },
    },
    security: { twoFactor: true, sessionTimeout: 30, apiAccess: true, loginAlerts: true },
  };
}

export function mergeSettings(base: AppSettingsShape, patch: Partial<AppSettingsShape>): AppSettingsShape {
  return {
    profile: { ...base.profile, ...(patch.profile ?? {}) },
    processing: {
      ...base.processing,
      ...(patch.processing ?? {}),
      sensitivityPolicy: {
        ...base.processing.sensitivityPolicy,
        ...(patch.processing?.sensitivityPolicy ?? {}),
      },
    },
    documents: {
      ...base.documents,
      ...(patch.documents ?? {}),
      enabledTypes: {
        ...base.documents.enabledTypes,
        ...(patch.documents?.enabledTypes ?? {}),
      },
    },
    notifications: {
      channels: { ...base.notifications.channels, ...(patch.notifications?.channels ?? {}) },
      events: { ...base.notifications.events, ...(patch.notifications?.events ?? {}) },
    },
    security: { ...base.security, ...(patch.security ?? {}) },
  };
}

export const DEFAULT_SETTINGS = defaultSettings({
  fullName: 'User',
  email: 'user@example.com',
  role: 'Operations Administrator',
});
