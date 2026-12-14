import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class ConversationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findActiveForProfile(profileId: string) {
    return this.prisma.conversation.findFirst({
      where: { profileId, status: { not: 'CLOSED' } },
      orderBy: { id: 'asc' },
      include: {
        messages: {
          orderBy: [{ sentAt: 'asc' }, { id: 'asc' }],
          take: 100,
          select: {
            id: true,
            role: true,
            text: true,
            sentAt: true,
            meta: true,
          },
        },
      },
    });
  }

  create(profileId: string) {
    return this.prisma.conversation.create({
      data: { id: randomUUID(), profileId, status: 'AI_ACTIVE' },
      include: {
        messages: {
          orderBy: [{ sentAt: 'asc' }, { id: 'asc' }],
          take: 100,
          select: {
            id: true,
            role: true,
            text: true,
            sentAt: true,
            meta: true,
          },
        },
      },
    });
  }

  findMessagesAfter(
    conversationId: string,
    cursor?: { id: string; sentAt: Date },
  ) {
    return this.prisma.message.findMany({
      where: {
        conversationId,
        ...(cursor
          ? {
              OR: [
                { sentAt: { gt: cursor.sentAt } },
                { sentAt: cursor.sentAt, id: { gt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ sentAt: 'asc' }, { id: 'asc' }],
      take: 100,
      select: { id: true, role: true, text: true, sentAt: true, meta: true },
    });
  }

  findMessage(conversationId: string, messageId: string) {
    return this.prisma.message.findFirst({
      where: { id: messageId, conversationId },
      select: { id: true, sentAt: true },
    });
  }

  createMessage(data: {
    conversationId: string;
    senderId?: string;
    role: 'USER' | 'ASSISTANT';
    text: string;
    meta?: object;
  }) {
    return this.prisma.message.create({
      data: {
        id: randomUUID(),
        ...data,
        sentAt: new Date(),
        ...(data.meta ? { meta: data.meta } : {}),
      },
      select: { id: true, role: true, text: true, sentAt: true, meta: true },
    });
  }
}
