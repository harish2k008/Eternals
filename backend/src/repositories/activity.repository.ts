import { prisma } from '../config/prisma.js';
import { notFound } from '../utils/errors.js';
import { maskSensitiveText } from '../utils/masking.js';

export interface SerializedActivity {
  id: string;
  kind: string;
  title: string;
  detail: string;
  documentId?: string;
  documentName: string;
  timestamp: string;
  readAt: string | null;
  dismissedAt: string | null;
}

function serializeActivity(item: {
  id: string;
  kind: string;
  title: string;
  detail: string;
  documentId: string | null;
  metadata: unknown;
  createdAt: Date;
  readAt: Date | null;
  dismissedAt: Date | null;
  document: { name: string; documentType?: string } | null;
}): SerializedActivity {
  const meta = (item.metadata ?? {}) as { documentName?: string };
  const docName = item.document?.name ?? meta.documentName ?? 'Document';
  const maskCtx = { documentType: item.document?.documentType, documentName: docName };
  return {
    id: item.id,
    kind: item.kind,
    title: maskSensitiveText(item.title, maskCtx),
    detail: maskSensitiveText(item.detail, maskCtx),
    documentId: item.documentId ?? undefined,
    documentName: docName,
    timestamp: item.createdAt.toISOString(),
    readAt: item.readAt?.toISOString() ?? null,
    dismissedAt: item.dismissedAt?.toISOString() ?? null,
  };
}

export async function listActivities(
  userId: string,
  limit = 30,
  options?: { activeOnly?: boolean },
): Promise<SerializedActivity[]> {
  const activities = await prisma.activity.findMany({
    where: {
      userId,
      ...(options?.activeOnly ? { dismissedAt: null } : {}),
    },
    include: { document: { select: { name: true, documentType: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
  });
  return activities.map(serializeActivity);
}

export async function markActivityRead(userId: string, activityId: string): Promise<SerializedActivity> {
  const existing = await prisma.activity.findFirst({
    where: { id: activityId, userId },
    include: { document: { select: { name: true, documentType: true } } },
  });
  if (!existing) throw notFound('Notification not found');
  if (existing.readAt) return serializeActivity(existing);
  const updated = await prisma.activity.update({
    where: { id: existing.id },
    data: { readAt: new Date() },
    include: { document: { select: { name: true, documentType: true } } },
  });
  return serializeActivity(updated);
}

export async function dismissActivity(userId: string, activityId: string): Promise<SerializedActivity> {
  const existing = await prisma.activity.findFirst({
    where: { id: activityId, userId },
    include: { document: { select: { name: true, documentType: true } } },
  });
  if (!existing) throw notFound('Notification not found');
  const now = new Date();
  const updated = await prisma.activity.update({
    where: { id: existing.id },
    data: {
      readAt: existing.readAt ?? now,
      dismissedAt: existing.dismissedAt ?? now,
    },
    include: { document: { select: { name: true, documentType: true } } },
  });
  return serializeActivity(updated);
}

export async function dismissAllActivities(userId: string): Promise<{ count: number; dismissedAt: string }> {
  const now = new Date();
  const result = await prisma.activity.updateMany({
    where: { userId, dismissedAt: null },
    data: { readAt: now, dismissedAt: now },
  });
  return { count: result.count, dismissedAt: now.toISOString() };
}
