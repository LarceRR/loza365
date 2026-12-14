import { z } from 'zod';

const timestamp = z.string().datetime({ offset: true });
const nullableTimestamp = timestamp.nullable();
const nullableText = z.string().nullable();

export const demoSchema = z
  .object({
    meta: z
      .object({
        project: z.string(),
        schemaVersion: z.literal(2),
        synthetic: z.literal(true),
        asOf: timestamp,
        timeZone: z.string(),
        notes: z.array(z.string()),
      })
      .strict(),
    profiles: z
      .array(
        z
          .object({
            id: z.string().min(1),
            fullName: z.string().min(1),
            loginEmail: z.string().email(),
            role: z.enum(['CLIENT', 'MANAGER']),
            revision: z.number().int().positive(),
          })
          .strict(),
      )
      .min(1),
    telegramConnections: z.array(
      z
        .object({
          id: z.string().min(1),
          profileId: z.string().min(1),
          connectedAt: timestamp,
          disconnectedAt: nullableTimestamp,
        })
        .strict(),
    ),
    orders: z.array(
      z
        .object({
          id: z.string().min(1),
          buyerId: z.string().min(1),
          createdAt: timestamp,
          paymentStatus: z.enum(['PAID', 'PENDING']),
          deliveryEmail: z.string().email(),
          status: z.enum(['COMPLETED', 'ISSUED', 'AWAITING_PAYMENT']),
        })
        .strict(),
    ),
    orderItems: z.array(
      z
        .object({
          id: z.string().min(1),
          orderId: z.string().min(1),
          type: z.enum(['SELF', 'GIFT']),
          package: z.string().min(1),
        })
        .strict(),
    ),
    certificates: z.array(
      z
        .object({
          id: z.string().min(1),
          code: z.string().min(1),
          orderItemId: z.string().min(1),
          recipientName: nullableText,
          recipientNameMode: z.enum(['NAMED', 'AT_ACTIVATION']),
          recipientEmail: z.string().email().nullable(),
          activatedAt: nullableTimestamp,
          revision: z.number().int().positive(),
        })
        .strict(),
    ),
    ownerships: z.array(
      z
        .object({
          id: z.string().min(1),
          certificateId: z.string().min(1),
          profileId: z.string().min(1),
          fromAt: timestamp,
          untilAt: nullableTimestamp,
        })
        .strict(),
    ),
    vines: z.array(
      z
        .object({
          id: z.string().min(1),
          variety: z.string().min(1),
          plot: z.string().min(1),
          row: z.number().int().positive(),
          bush: z.number().int().positive(),
        })
        .strict(),
    ),
    vineAssignments: z.array(
      z
        .object({
          id: z.string().min(1),
          certificateId: z.string().min(1),
          vineId: z.string().min(1),
          fromAt: timestamp,
          untilAt: nullableTimestamp,
        })
        .strict(),
    ),
    nameplates: z.array(
      z
        .object({
          id: z.string().min(1),
          certificateId: z.string().min(1),
          printedName: z.string().min(1),
          manufacturedAt: nullableTimestamp,
          installedAt: nullableTimestamp,
        })
        .strict(),
    ),
    photos: z.array(
      z
        .object({
          id: z.string().min(1),
          assignmentId: z.string().min(1),
          stage: z.enum(['VINEYARD', 'NAMEPLATE_READY', 'INSTALLATION']),
          capturedAt: timestamp,
          reviewStatus: z.enum(['APPROVED', 'PENDING', 'REJECTED']),
          scheduledPublicationAt: nullableTimestamp,
        })
        .strict(),
    ),
    deliveries: z.array(
      z
        .object({
          id: z.string().min(1),
          photoId: z.string().min(1),
          recipientId: z.string().min(1),
          channel: z.enum(['CABINET', 'TELEGRAM']),
          status: z.enum([
            'VISIBLE',
            'NOT_PUBLISHED',
            'PENDING',
            'SCHEDULED',
            'SENT',
            'SKIPPED',
            'FAILED',
            'REVOKED',
            'UNKNOWN',
          ]),
          reason: nullableText,
          nextAttemptAt: nullableTimestamp,
          revokedAt: nullableTimestamp,
        })
        .strict(),
    ),
    deliveryAttempts: z.array(
      z
        .object({
          id: z.string().min(1),
          deliveryId: z.string().min(1),
          attempt: z.number().int().positive(),
          at: timestamp,
          result: z.enum(['SUCCESS', 'FAILED', 'UNKNOWN']),
          errorCode: nullableText,
        })
        .strict(),
    ),
    knowledgeBase: z.array(
      z
        .object({
          id: z.string().min(1),
          title: z.string().min(1),
          text: z.string(),
          status: z.enum(['PUBLISHED', 'ARCHIVED']),
          version: z.number().int().positive(),
        })
        .strict(),
    ),
    conversations: z.array(
      z
        .object({
          id: z.string().min(1),
          profileId: z.string().min(1),
          status: z.enum([
            'AI_ACTIVE',
            'WAITING_FOR_MANAGER',
            'MANAGER_ACTIVE',
            'CLOSED',
          ]),
          assignedManagerId: z.string().nullable().optional(),
        })
        .strict(),
    ),
    messages: z.array(
      z
        .object({
          id: z.string().min(1),
          conversationId: z.string().min(1),
          senderId: z.string().nullable(),
          sentAt: timestamp,
          text: z.string(),
        })
        .strict(),
    ),
    tickets: z.array(
      z
        .object({
          id: z.string().min(1),
          conversationId: z.string().min(1),
          priority: z.enum(['NORMAL', 'URGENT']),
          createdAt: timestamp,
          status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']),
          assignedTo: z.string().nullable(),
          summary: z.string().min(1),
          facts: z.array(z.string()),
          openQuestion: z.string(),
        })
        .strict(),
    ),
  })
  .strict();

export type DemoData = z.infer<typeof demoSchema>;
