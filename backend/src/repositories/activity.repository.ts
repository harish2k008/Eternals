import { prisma } from '../config/prisma.js';

export async function listActivities(userId: string, limit = 30) {
  const activities = await prisma.activity.findMany({
    where: { userId },
    include: { document: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
  return activities.map((item) => {
    const meta = (item.metadata ?? {}) as { documentName?: string };
    return {
      id: item.id,
      kind: item.kind,
      title: item.title,
      detail: item.detail,
      documentId: item.documentId ?? undefined,
      documentName: item.document?.name ?? meta.documentName ?? 'Document',
      timestamp: item.createdAt.toISOString(),
    };
  });
}
