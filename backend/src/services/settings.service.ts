import { env } from '../config/env.js';
import { prisma } from '../config/prisma.js';
import { defaultSettings, mergeSettings, type AppSettingsShape } from '../config/defaultSettings.js';
import { isGeminiConfigured, getGeminiModel, getGeminiFallbackModel } from './gemini.service.js';
import { conflict } from '../utils/errors.js';
import type { AuthUser } from '../types/index.js';

async function loadBase(userId: string): Promise<AppSettingsShape> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { fullName: true, email: true, role: true },
  });
  const stored = await prisma.applicationSettings.findUnique({ where: { userId } });
  const base = defaultSettings(user);
  if (stored && stored.data && typeof stored.data === 'object') {
    return mergeSettings(base, stored.data as Partial<AppSettingsShape>);
  }
  return base;
}

export async function getSettings(userId: string) {
  const settings = await loadBase(userId);
  // Keep the profile in sync with the authenticated account.
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { fullName: true, email: true, role: true },
  });
  settings.profile.fullName = user.fullName;
  settings.profile.email = user.email;
  settings.profile.role = user.role;
  return settings;
}

export async function updateSettings(user: AuthUser, patch: Partial<AppSettingsShape>) {
  const current = await loadBase(user.id);
  const merged = mergeSettings(current, patch);

  if (patch.profile?.email && patch.profile.email.toLowerCase() !== user.email.toLowerCase()) {
    const existing = await prisma.user.findUnique({ where: { email: patch.profile.email.toLowerCase() } });
    if (existing && existing.id !== user.id) {
      throw conflict('That email address is already used by another account.');
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.applicationSettings.upsert({
      where: { userId: user.id },
      update: { data: merged as unknown as object },
      create: { userId: user.id, data: merged as unknown as object },
    });
    await tx.user.update({
      where: { id: user.id },
      data: {
        fullName: merged.profile.fullName || user.fullName,
        email: merged.profile.email ? merged.profile.email.toLowerCase() : user.email,
        role: merged.profile.role || user.role,
      },
    });
    await tx.auditLog.create({
      data: {
        userId: user.id,
        action: 'settings.updated',
        title: 'Settings updated',
        detail: 'Workspace settings were saved.',
      },
    });
  });

  return getSettings(user.id);
}

export function getAiStatus() {
  const primary = getGeminiModel();
  const fallback = getGeminiFallbackModel();
  return {
    configured: isGeminiConfigured(),
    model: primary,
    fallbackModel: fallback,
    provider: 'Google Gemini',
    message: isGeminiConfigured()
      ? `Connected to ${primary}${fallback ? ` (fallback: ${fallback})` : ''}. The API key is stored on the server and is never sent to the browser.`
      : 'GEMINI_API_KEY is not set on the server. Add it to backend/.env and restart the backend.',
  };
}

/** Non-secret workspace, upload, and account security summary for the Settings page. */
export async function getSecuritySummary(userId: string) {
  const [user, docStats, lastLogin, lastPasswordChange, recentEvents] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, fullName: true, role: true, createdAt: true, updatedAt: true },
    }),
    prisma.document.aggregate({
      where: { userId },
      _count: { _all: true },
      _sum: { sizeBytes: true },
    }),
    prisma.auditLog.findFirst({
      where: { userId, action: 'auth.login' },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    }),
    prisma.auditLog.findFirst({
      where: { userId, action: 'auth.password_changed' },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    }),
    prisma.auditLog.findMany({
      where: { userId, action: { startsWith: 'auth.' } },
      orderBy: { createdAt: 'desc' },
      take: 8,
      select: { id: true, action: true, title: true, detail: true, createdAt: true },
    }),
  ]);

  return {
    supportedFormats: ['PDF', 'DOCX', 'PNG', 'JPG', 'JPEG'],
    serverMaxUploadMb: env.MAX_UPLOAD_SIZE_MB,
    sessionDuration: env.JWT_EXPIRES_IN,
    account: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    },
    storage: {
      documentCount: docStats._count._all,
      totalBytes: docStats._sum.sizeBytes ?? 0,
    },
    lastLoginAt: lastLogin?.createdAt.toISOString() ?? null,
    lastPasswordChangedAt: lastPasswordChange?.createdAt.toISOString() ?? null,
    recentSecurityEvents: recentEvents.map((event) => ({
      id: event.id,
      action: event.action,
      title: event.title,
      detail: event.detail,
      createdAt: event.createdAt.toISOString(),
    })),
  };
}
