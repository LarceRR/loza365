import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

type ClientTicketInput = {
  profileId: string;
  conversationId: string;
  summary: string;
  facts: string[];
  openQuestion: string;
  priority: 'NORMAL' | 'URGENT';
};

const messageSelect = {
  id: true,
  sequence: true,
  role: true,
  text: true,
  sentAt: true,
  meta: true,
} as const;

@Injectable()
export class HandoffRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async createOrFindClientTicket(input: ClientTicketInput) {
    const dedupKey = deriveTicketDedupKey(
      input.profileId,
      input.summary,
      input.conversationId,
    );

    try {
      return await this.prisma.$transaction(async (tx) => {
        const conversation = await tx.conversation.findFirst({
          where: {
            id: input.conversationId,
            profileId: input.profileId,
          },
          select: { id: true, status: true, assignedManagerId: true },
        });
        if (!conversation) throw new NotFoundException();

        const existing = await tx.ticket.findFirst({
          where: { dedupKey, status: { not: 'RESOLVED' } },
          select: {
            id: true,
            number: true,
            status: true,
            priority: true,
            assignedTo: true,
          },
        });
        if (existing) {
          const managerId =
            (existing.status === 'IN_PROGRESS' ? existing.assignedTo : null) ??
            conversation.assignedManagerId;
          await tx.conversation.update({
            where: { id: conversation.id },
            data: {
              status: managerId ? 'MANAGER_ACTIVE' : 'WAITING_FOR_MANAGER',
              assignedManagerId: managerId,
            },
          });
          await tx.assistantTask.updateMany({
            where: {
              conversationId: input.conversationId,
              status: { in: ['QUEUED', 'PROCESSING', 'RETRYING'] },
            },
            data: {
              // The task is stopped because a manager now owns the conversation.
              // This is a successful handoff, not a processing failure.
              status: 'COMPLETED',
              lockedAt: null,
              lockToken: null,
              lastErrorCode: null,
            },
          });
          const handoffMessage = conversation.status === 'AI_ACTIVE'
            ? await tx.message.create({
                data: {
                  id: randomUUID(),
                  conversationId: input.conversationId,
                  role: 'SYSTEM',
                  sentAt: new Date(),
                  text: 'Ваш вопрос передан менеджеру. История переписки уже приложена к обращению. Обычно мы отвечаем в течение 15 минут.',
                  meta: { type: 'HANDOFF_REUSED', ticketNumber: existing.number },
                },
                select: messageSelect,
              })
            : null;
          return {
            created: false,
            ticket: existing,
            message: handoffMessage ? serializeMessage(handoffMessage) : null,
          };
        }

        const ticket = await tx.ticket.create({
          data: {
            id: randomUUID(),
            conversationId: input.conversationId,
            priority: input.priority,
            createdAt: new Date(),
            status: 'OPEN',
            summary: input.summary.slice(0, 500),
            facts: input.facts as Prisma.InputJsonValue,
            openQuestion: input.openQuestion.slice(0, 500),
            dedupKey,
          },
          select: {
            id: true,
            number: true,
            status: true,
            priority: true,
            assignedTo: true,
          },
        });

        await this.audit.record(tx, {
          actorId: input.profileId,
          action: 'HANDOFF_CREATED',
          entity: 'TICKET',
          entityId: ticket.id,
          outcome: 'SUCCESS',
          details: {
            conversationId: input.conversationId,
            ticketNumber: ticket.number,
          },
        });

        await tx.conversation.update({
          where: { id: conversation.id },
          data: {
            status: conversation.assignedManagerId
              ? 'MANAGER_ACTIVE'
              : 'WAITING_FOR_MANAGER',
          },
        });

        await tx.assistantTask.updateMany({
          where: {
            conversationId: input.conversationId,
            status: { in: ['QUEUED', 'PROCESSING', 'RETRYING'] },
          },
          data: {
            // The task is stopped because a manager now owns the conversation.
            // This is a successful handoff, not a processing failure.
            status: 'COMPLETED',
            lockedAt: null,
            lockToken: null,
            lastErrorCode: null,
          },
        });

        const message = await tx.message.create({
          data: {
            id: randomUUID(),
            conversationId: input.conversationId,
            role: 'SYSTEM',
            sentAt: new Date(),
            text:
              'Ваш вопрос передан менеджеру. История переписки уже приложена к обращению. Обычно мы отвечаем в течение 15 минут.',
            meta: {
              type: 'HANDOFF_CREATED',
              ticketNumber: ticket.number,
            },
          },
          select: messageSelect,
        });

        return {
          created: true,
          ticket,
          message: serializeMessage(message),
        };
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;

      const existing = await this.prisma.ticket.findFirst({
        where: { dedupKey, status: { not: 'RESOLVED' } },
        select: {
          id: true,
          number: true,
          status: true,
          priority: true,
          assignedTo: true,
        },
      });
      if (existing) return { created: false, ticket: existing, message: null };
      throw error;
    }
  }

  listQueue() {
    return this.prisma.ticket.findMany({
      where: { status: { in: ['OPEN', 'IN_PROGRESS'] } },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        number: true,
        priority: true,
        status: true,
        createdAt: true,
        summary: true,
        facts: true,
        openQuestion: true,
        assignedTo: true,
        assignee: { select: { fullName: true } },
        conversation: {
          select: {
            id: true,
            profileId: true,
            profile: { select: { fullName: true } },
            messages: {
              orderBy: { sequence: 'desc' },
              take: 1,
              select: { role: true, text: true, sentAt: true },
            },
          },
        },
      },
    });
  }

  async findTicket(ticketId: string) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      select: {
        id: true,
        number: true,
        priority: true,
        status: true,
        createdAt: true,
        summary: true,
        facts: true,
        openQuestion: true,
        assignedTo: true,
        assignee: { select: { id: true, fullName: true } },
        conversation: {
          select: {
            id: true,
            profileId: true,
            status: true,
            profile: { select: { fullName: true } },
            messages: {
              orderBy: { sequence: 'desc' },
              take: 200,
              select: {
                ...messageSelect,
                sender: { select: { fullName: true } },
              },
            },
          },
        },
      },
    });
    if (!ticket) return null;
    return {
      ...ticket,
      conversation: {
        ...ticket.conversation,
        messages: [...ticket.conversation.messages].reverse().map(serializeMessage),
      },
    };
  }

  async claimTicket(ticketId: string, managerId: string) {
    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.findUnique({
        where: { id: ticketId },
        select: { id: true, status: true, assignedTo: true, conversationId: true },
      });
      if (!ticket) throw new NotFoundException();
      if (ticket.status === 'RESOLVED') {
        throw new ConflictException('Обращение уже закрыто');
      }
      const alreadyClaimedByThisManager =
        ticket.status === 'IN_PROGRESS' && ticket.assignedTo === managerId;
      if (
        !alreadyClaimedByThisManager &&
        (ticket.status !== 'OPEN' || ticket.assignedTo !== null)
      ) {
        throw new ConflictException('Обращение уже взял другой менеджер');
      }

      // A conversation has one active manager, even when it contains several tickets.
      const conversationLocked = await tx.conversation.updateMany({
        where: {
          id: ticket.conversationId,
          status: { in: ['AI_ACTIVE', 'WAITING_FOR_MANAGER', 'MANAGER_ACTIVE'] },
          OR: [{ assignedManagerId: null }, { assignedManagerId: managerId }],
        },
        data: {
          status: 'MANAGER_ACTIVE',
          assignedManagerId: managerId,
        },
      });
      if (conversationLocked.count !== 1) {
        throw new ConflictException('Диалог уже ведёт другой менеджер');
      }

      if (alreadyClaimedByThisManager) {
        return { id: ticket.id, conversationId: ticket.conversationId };
      }

      const claimed = await tx.ticket.updateMany({
        where: { id: ticketId, status: 'OPEN', assignedTo: null },
        data: { status: 'IN_PROGRESS', assignedTo: managerId },
      });
      if (claimed.count !== 1) {
        const current = await tx.ticket.findUnique({
          where: { id: ticketId },
          select: { status: true, assignedTo: true },
        });
        if (current?.status === 'IN_PROGRESS' && current.assignedTo === managerId) {
          return { id: ticket.id, conversationId: ticket.conversationId };
        }
        throw new ConflictException('Обращение уже взял другой менеджер');
      }
      await this.audit.record(tx, {
        actorId: managerId,
        action: 'HANDOFF_CLAIMED',
        entity: 'TICKET',
        entityId: ticket.id,
        outcome: 'SUCCESS',
        details: { conversationId: ticket.conversationId },
      });

      return { id: ticket.id, conversationId: ticket.conversationId };
    });
  }

  async addManagerMessage(input: {
    ticketId: string;
    managerId: string;
    text: string;
    clientMessageId: string;
  }) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const ticket = await tx.ticket.findUnique({
          where: { id: input.ticketId },
          select: {
            id: true,
            status: true,
            assignedTo: true,
            conversationId: true,
          },
        });
        if (!ticket) throw new NotFoundException();
        const duplicate = await tx.message.findUnique({
          where: { clientMessageId: input.clientMessageId },
          select: {
            id: true,
            sequence: true,
            conversationId: true,
            senderId: true,
            text: true,
            role: true,
            sentAt: true,
            meta: true,
          },
        });
        if (duplicate) {
          if (
            duplicate.conversationId !== ticket.conversationId ||
            duplicate.senderId !== input.managerId ||
            duplicate.text !== input.text ||
            duplicate.role !== 'MANAGER'
          ) {
            throw new ConflictException('Ключ сообщения уже использован');
          }
          return { message: serializeMessage(duplicate), duplicate: true };
        }
        if (
          ticket.status !== 'IN_PROGRESS' ||
          ticket.assignedTo !== input.managerId
        ) {
          throw new ConflictException('Сначала возьмите обращение в работу');
        }
        // Lock the ticket so a concurrent resolve cannot race a manager reply.
        const stillAssigned = await tx.ticket.updateMany({
          where: {
            id: input.ticketId,
            status: 'IN_PROGRESS',
            assignedTo: input.managerId,
          },
          data: { status: 'IN_PROGRESS' },
        });
        if (stillAssigned.count !== 1) {
          throw new ConflictException('Обращение уже закрыто или передано другому менеджеру');
        }

        const message = await tx.message.create({
          data: {
            id: randomUUID(),
            conversationId: ticket.conversationId,
            senderId: input.managerId,
            role: 'MANAGER',
            text: input.text,
            clientMessageId: input.clientMessageId,
            sentAt: new Date(),
          },
          select: messageSelect,
        });
        await tx.conversation.update({
          where: { id: ticket.conversationId },
          data: {
            status: 'MANAGER_ACTIVE',
            assignedManagerId: input.managerId,
          },
        });
        await this.audit.record(tx, {
          actorId: input.managerId,
          action: 'HANDOFF_MANAGER_MESSAGE',
          entity: 'TICKET',
          entityId: ticket.id,
          outcome: 'SUCCESS',
          details: { conversationId: ticket.conversationId },
        });
        return { message: serializeMessage(message), duplicate: false };
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
      const [duplicate, ticket] = await Promise.all([
        this.prisma.message.findUnique({
          where: { clientMessageId: input.clientMessageId },
          select: {
            id: true,
            sequence: true,
            conversationId: true,
            senderId: true,
            text: true,
            role: true,
            sentAt: true,
            meta: true,
          },
        }),
        this.prisma.ticket.findUnique({
          where: { id: input.ticketId },
          select: { conversationId: true, assignedTo: true },
        }),
      ]);
      if (
        duplicate &&
        ticket &&
        duplicate.conversationId === ticket.conversationId &&
        ticket.assignedTo === input.managerId &&
        duplicate.senderId === input.managerId &&
        duplicate.text === input.text &&
        duplicate.role === 'MANAGER'
      ) {
        return { message: serializeMessage(duplicate), duplicate: true };
      }
      throw error;
    }
  }

  async resolveTicket(ticketId: string, managerId: string) {
    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.findUnique({
        where: { id: ticketId },
        select: {
          id: true,
          status: true,
          assignedTo: true,
          conversationId: true,
        },
      });
      if (!ticket) throw new NotFoundException();
      if (ticket.status === 'RESOLVED') return { id: ticket.id, alreadyResolved: true };
      if (
        ticket.status !== 'IN_PROGRESS' ||
        ticket.assignedTo !== managerId
      ) {
        throw new ConflictException('Закрыть обращение может назначенный менеджер');
      }

      const resolved = await tx.ticket.updateMany({
        where: { id: ticketId, status: 'IN_PROGRESS', assignedTo: managerId },
        data: { status: 'RESOLVED' },
      });
      if (resolved.count !== 1) {
        const current = await tx.ticket.findUnique({
          where: { id: ticketId },
          select: { status: true },
        });
        if (current?.status === 'RESOLVED') {
          return { id: ticketId, alreadyResolved: true };
        }
        throw new ConflictException('Обращение уже закрыто или назначено другому менеджеру');
      }
      await this.audit.record(tx, {
        actorId: managerId,
        action: 'HANDOFF_RESOLVED',
        entity: 'TICKET',
        entityId: ticket.id,
        outcome: 'SUCCESS',
        details: { conversationId: ticket.conversationId },
      });
      const conversationLocked = await tx.conversation.updateMany({
        where: {
          id: ticket.conversationId,
          status: { in: ['AI_ACTIVE', 'WAITING_FOR_MANAGER', 'MANAGER_ACTIVE'] },
          OR: [{ assignedManagerId: null }, { assignedManagerId: managerId }],
        },
        data: { status: 'MANAGER_ACTIVE', assignedManagerId: managerId },
      });
      if (conversationLocked.count !== 1) {
        throw new ConflictException('Диалог уже ведёт другой менеджер');
      }

      const remainingAssignedTicket = await tx.ticket.findFirst({
        where: {
          conversationId: ticket.conversationId,
          status: 'IN_PROGRESS',
          assignedTo: { not: null },
        },
        orderBy: { createdAt: 'asc' },
        select: { assignedTo: true },
      });
      const remainingTicket = remainingAssignedTicket
        ? null
        : await tx.ticket.findFirst({
            where: {
              conversationId: ticket.conversationId,
              status: { in: ['OPEN', 'IN_PROGRESS'] },
            },
            select: { id: true },
          });
      const assignedManagerId = remainingAssignedTicket?.assignedTo ?? null;
      const hasRemainingTickets = Boolean(remainingAssignedTicket || remainingTicket);
      await tx.conversation.update({
        where: { id: ticket.conversationId },
        data: {
          status: assignedManagerId
            ? 'MANAGER_ACTIVE'
            : hasRemainingTickets
              ? 'WAITING_FOR_MANAGER'
              : 'AI_ACTIVE',
          assignedManagerId,
        },
      });
      await tx.message.create({
        data: {
          id: randomUUID(),
          conversationId: ticket.conversationId,
          role: 'SYSTEM',
          sentAt: new Date(),
          text: assignedManagerId
            ? 'Обращение закрыто. Менеджер продолжит работу по остальным обращениям.'
            : hasRemainingTickets
              ? 'Обращение закрыто. В диалоге осталось ещё одно обращение для менеджера.'
              : 'Менеджер закрыл обращение. Теперь вам снова отвечает ассистент.',
          meta: {
            type: 'HANDOFF_RESOLVED',
            ticketId,
            hasRemainingTickets,
          },
        },
      });

      return { id: ticket.id, alreadyResolved: false };
    });
  }
}

export function deriveTicketDedupKey(
  profileId: string,
  reason: string,
  entityId: string,
): string {
  return createHash('sha256')
    .update(
      profileId +
        '\0' +
        reason.trim().toLocaleLowerCase('ru-RU') +
        '\0' +
        entityId,
    )
    .digest('hex');
}

function serializeMessage<T extends { sequence: bigint }>(message: T) {
  return { ...message, sequence: message.sequence.toString() };
}

function isUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }
  const value = error as { code?: string; meta?: { code?: string } };
  return (
    value.code === 'P2002' ||
    value.code === '23505' ||
    (value.code === 'P2010' && value.meta?.code === '23505')
  );
}
