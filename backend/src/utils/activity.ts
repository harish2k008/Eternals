import type { Prisma } from '@prisma/client';
import { cleanDbJson, cleanDbString } from './textSanitize.js';

type Db = Prisma.TransactionClient;

export type ActivityKind =
  | 'upload'
  | 'classification'
  | 'ocr'
  | 'extraction'
  | 'duplicate'
  | 'validation'
  | 'review';

export interface ActivityInput {
  userId: string;
  documentId?: string | null;
  kind: ActivityKind;
  action: string;
  title: string;
  detail: string;
  metadata?: unknown;
  ip?: string;
  readAt?: Date | null;
  dismissedAt?: Date | null;
}

/** Write an activity feed entry and its matching audit log inside the current transaction. */
export async function recordActivity(db: Db, input: ActivityInput) {
  const title = cleanDbString(input.title);
  const detail = cleanDbString(input.detail);
  const action = cleanDbString(input.action);
  const metadata = (input.metadata !== undefined ? cleanDbJson(input.metadata) : undefined) as
    | Prisma.InputJsonValue
    | undefined;
  await db.activity.create({
    data: {
      userId: input.userId,
      documentId: input.documentId ?? null,
      kind: input.kind,
      title,
      detail,
      metadata,
      ...(input.readAt !== undefined ? { readAt: input.readAt } : {}),
      ...(input.dismissedAt !== undefined ? { dismissedAt: input.dismissedAt } : {}),
    },
  });
  await db.auditLog.create({
    data: {
      userId: input.userId,
      documentId: input.documentId ?? null,
      action,
      title,
      detail,
      metadata,
      ip: input.ip,
    },
  });
}

/** Mark pending review/action notifications for a document as read and dismissed in PostgreSQL. */
export async function dismissPendingReviewNotifications(
  db: Db,
  userId: string,
  documentId: string,
  now = new Date(),
) {
  await db.activity.updateMany({
    where: {
      userId,
      documentId,
      dismissedAt: null,
      OR: [
        { kind: 'review' },
        {
          title: {
            in: [
              'Processing completed · awaiting review',
              'Classification needs confirmation',
              'Final verification failed',
            ],
          },
        },
      ],
    },
    data: { readAt: now, dismissedAt: now },
  });
}

export async function auditOnly(
  db: Db,
  input: Omit<ActivityInput, 'kind' | 'title'> & { title?: string },
) {
  await db.auditLog.create({
    data: {
      userId: input.userId,
      documentId: input.documentId ?? null,
      action: cleanDbString(input.action),
      title: cleanDbString(input.title ?? input.action),
      detail: cleanDbString(input.detail),
      metadata: (input.metadata !== undefined ? cleanDbJson(input.metadata) : undefined) as
        | Prisma.InputJsonValue
        | undefined,
      ip: input.ip,
    },
  });
}
