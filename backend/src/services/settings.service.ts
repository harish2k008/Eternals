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
