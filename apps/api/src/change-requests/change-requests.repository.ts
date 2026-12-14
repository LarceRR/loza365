import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type {
  PendingAction,
  PendingActionEntity,
  PendingActionField,
  PendingActionStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

const certificateSelect = {
  id: true,
  code: true,
  revision: true,
  recipientName: true,
  recipientNameMode: true,
  activatedAt: true,
  orderItem: {
    select: {
      type: true,
      order: { select: { buyerId: true } },
    },
  },
  ownerships: {
    select: { profileId: true, fromAt: true, untilAt: true },
  },
  nameplate: { select: { manufacturedAt: true } },
} satisfies Prisma.CertificateSelect;

@Injectable()
export class ChangeRequestsRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(callback);
  }

  findOwnedConversation(conversationId: string, profileId: string) {
    return this.prisma.conversation.findFirst({
      where: { id: conversationId, profileId },
      select: { id: true },
    });
  }

  async cancelPending(
    tx: Prisma.TransactionClient,
    input: {
      profileId: string;
      entity: PendingActionEntity;
      entityId: string;
      field: PendingActionField;
    },
  ): Promise<{ id: string; conversationId: string }[]> {
    const where = { ...input, status: 'PENDING' as const };
    const previous = await tx.pendingAction.findMany({
      where,
      select: { id: true, conversationId: true },
    });
    if (previous.length > 0) {
      await tx.pendingAction.updateMany({
        where,
        data: { status: 'CANCELLED' },
      });
    }
    return previous;
  }

  findBySourceTask(tx: Prisma.TransactionClient, sourceTaskId: string) {
    return tx.pendingAction.findUnique({ where: { sourceTaskId } });
  }

  createPending(
    tx: Prisma.TransactionClient,
    input: {
      profileId: string;
      conversationId: string;
      entity: PendingActionEntity;
      entityId: string;
      field: PendingActionField;
      oldValue: string | null;
      newValue: string;
      expectedVersion: number;
      expiresAt: Date;
      sourceTaskId?: string;
    },
  ) {
    return tx.pendingAction.create({
      data: {
        ...input,
        ...(input.sourceTaskId ? { sourceTaskId: input.sourceTaskId } : {}),
        status: 'PENDING',
      },
    });
  }

  async lockPendingAction(
    tx: Prisma.TransactionClient,
    id: string,
    profileId: string,
  ): Promise<PendingAction | null> {
    const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT "id"
      FROM "pending_actions"
      WHERE "id" = ${id}::uuid AND "profile_id" = ${profileId}
      FOR UPDATE
    `);
    if (rows.length === 0) return null;
    return tx.pendingAction.findUnique({ where: { id } });
  }

  async lockProfile(tx: Prisma.TransactionClient, id: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT "id" FROM "profiles" WHERE "id" = ${id} FOR UPDATE
    `);
    if (rows.length === 0) return null;
    return tx.profile.findUnique({
      where: { id },
      select: { id: true, fullName: true, revision: true, role: true },
    });
  }

  async lockCertificate(tx: Prisma.TransactionClient, id: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT "id" FROM "certificates" WHERE "id" = ${id} FOR UPDATE
    `);
    if (rows.length === 0) return null;
    return tx.certificate.findUnique({
      where: { id },
      select: certificateSelect,
    });
  }

  updateProfileName(
    tx: Prisma.TransactionClient,
    input: { id: string; revision: number; oldValue: string; newValue: string },
  ) {
    return tx.profile.updateMany({
      where: {
        id: input.id,
        revision: input.revision,
        fullName: input.oldValue,
      },
      data: {
        fullName: input.newValue,
        revision: { increment: 1 },
      },
    });
  }

  updateCertificateName(
    tx: Prisma.TransactionClient,
    input: {
      id: string;
      revision: number;
      oldValue: string | null;
      newValue: string;
    },
  ) {
    return tx.certificate.updateMany({
      where: {
        id: input.id,
        revision: input.revision,
        recipientName: input.oldValue,
      },
      data: {
        recipientName: input.newValue,
        revision: { increment: 1 },
      },
    });
  }

  updateAction(
    tx: Prisma.TransactionClient,
    id: string,
    data: Prisma.PendingActionUpdateInput,
  ) {
    return tx.pendingAction.update({ where: { id }, data });
  }

  async updateConfirmationCard(
    tx: Prisma.TransactionClient,
    conversationId: string,
    actionId: string,
    status: PendingActionStatus,
    result?: unknown,
  ) {
    const patch = JSON.stringify({
      status,
      ...(result === undefined ? {} : { result }),
    });
    await tx.$executeRaw(Prisma.sql`
      UPDATE "messages"
      SET "meta" = jsonb_set(
        COALESCE("meta", '{}'::jsonb),
        '{confirmationCard}',
        COALESCE("meta"->'confirmationCard', '{}'::jsonb) || ${patch}::jsonb,
        true
      )
      WHERE "conversation_id" = ${conversationId}
        AND "meta"->'confirmationCard'->>'actionId' = ${actionId}
    `);
  }

  createSystemMessage(
    tx: Prisma.TransactionClient,
    conversationId: string,
    text: string,
    meta: Prisma.InputJsonValue = {},
  ) {
    return tx.message.create({
      data: {
        id: randomUUID(),
        conversationId,
        role: 'SYSTEM',
        sentAt: new Date(),
        text,
        meta,
      },
    });
  }

  async readCurrentValue(
    entity: PendingActionEntity,
    entityId: string,
  ): Promise<string | null | undefined> {
    if (entity === 'PROFILE') {
      const row = await this.prisma.profile.findUnique({
        where: { id: entityId },
        select: { fullName: true },
      });
      return row?.fullName;
    }
    const row = await this.prisma.certificate.findUnique({
      where: { id: entityId },
      select: { recipientName: true },
    });
    return row?.recipientName;
  }

  async createVerificationTicket(
    tx: Prisma.TransactionClient,
    input: {
      actionId: string;
      conversationId: string;
      entity: string;
      entityId: string;
      expectedVersion: number;
    },
  ) {
    const dedupKey = createHash('sha256')
      .update('change-verification:' + input.actionId)
      .digest('hex');
    const existing = await tx.ticket.findFirst({
      where: { dedupKey, status: { not: 'RESOLVED' } },
      select: { id: true, number: true },
    });
    if (existing) return existing;

    return tx.ticket.create({
      data: {
        id: randomUUID(),
        conversationId: input.conversationId,
        priority: 'URGENT',
        createdAt: new Date(),
        status: 'OPEN',
        summary: 'Не удалось автоматически сверить результат изменения',
        facts: {
          actionId: input.actionId,
          entity: input.entity,
          entityId: input.entityId,
          expectedVersion: input.expectedVersion,
        },
        openQuestion: 'Проверить фактическое значение и определить безопасный следующий шаг.',
        dedupKey,
      },
      select: { id: true, number: true },
    });
  }
}
