import type { AppSettings } from '../types';

export const defaultSettings: AppSettings = {
  profile: {
    fullName: 'Deadpool',
    email: 'deadpool@eternals.example',
    role: 'Operations Administrator',
    department: 'Operations & Compliance',
    timezone: 'America/Los_Angeles',
    language: 'English (US)',
  },
  processing: {
    autoClassify: true,
    targetedRetry: true,
    confidenceThreshold: 92,
    retryAttempts: 2,
    ocrLanguage: 'English (US)',
    duplicateSensitivity: 'medium',
    maxConcurrency: 4,
  },
  documents: {
    enabledTypes: {
      Invoice: true,
      Certificate: true,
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
  security: {
    twoFactor: true,
    sessionTimeout: 30,
    apiAccess: true,
    loginAlerts: true,
  },
};
