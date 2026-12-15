import { ConflictException } from '@nestjs/common';
import { deriveTicketDedupKey as deriveSeedTicketDedupKey } from '../../prisma/demo-mapper.js';
import { HandoffRepository, deriveTicketDedupKey } from './handoff.repository.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

describe('HandoffRepository', () => {
  it('uses the same deduplication key as demo seeding for existing R51/R52 tickets', () => {
    for (const [profileId, summary, conversationId] of [
      ['U5', 'Фото исчезло из кабинета', 'CHAT-52'],
      ['U6', 'Сбой отправки фото в Telegram', 'CHAT-51'],
    ]) {
      expect(deriveTicketDedupKey(profileId, summary, conversationId)).toBe(
        deriveSeedTicketDedupKey(profileId, summary, conversationId),
      );
    }
  });

  it('reuses an active ticket without creating another ticket or system message', async () => {
    const existing = {
      id: 'R52',
      number: 52,
      status: 'OPEN',
      priority: 'URGENT',
      assignedTo: null,
    };
    const transaction = {
      conversation: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'CHAT-52',
          status: 'WAITING_FOR_MANAGER',
          assignedManagerId: null,
        }),
        update: vi.fn(),
      },
      ticket: {
        findFirst: vi.fn().mockResolvedValue(existing),
        create: vi.fn(),
      },
      message: { create: vi.fn() },
      assistantTask: { updateMany: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn((callback: (tx: unknown) => unknown) =>
        callback(transaction),
      ),
      ticket: { findFirst: vi.fn() },
    };
    const audit = { record: vi.fn() };
    const repository = new HandoffRepository(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    const result = await repository.createOrFindClientTicket({
      profileId: 'U5',
      conversationId: 'CHAT-52',
      summary: 'Фото исчезло из кабинета',
      facts: ['D11: публикация отозвана'],
      openQuestion: 'Уточнить причину отзыва.',
      priority: 'URGENT',
    });

    expect(result).toEqual({
      created: false,
      ticket: existing,
      message: null,
    });
    expect(transaction.ticket.create).not.toHaveBeenCalled();
    expect(transaction.message.create).not.toHaveBeenCalled();
    expect(transaction.conversation.update).toHaveBeenCalledWith({
      where: { id: 'CHAT-52' },
      data: { status: 'WAITING_FOR_MANAGER', assignedManagerId: null },
    });
    expect(transaction.assistantTask.updateMany).toHaveBeenCalledWith({
      where: {
        conversationId: 'CHAT-52',
        status: { in: ['QUEUED', 'PROCESSING', 'RETRYING'] },
      },
      data: {
        status: 'FAILED',
        lockedAt: null,
        lockToken: null,
        lastErrorCode: 'HANDED_OFF_TO_MANAGER',
      },
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not allow two managers to claim the same open ticket', async () => {
    const transaction = {
      ticket: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'T-1',
          status: 'OPEN',
          assignedTo: null,
          conversationId: 'CHAT-1',
        }),
        updateMany: vi.fn(),
      },
      conversation: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const prisma = {
      $transaction: vi.fn((callback: (tx: unknown) => unknown) =>
        callback(transaction),
      ),
    };
    const repository = new HandoffRepository(
      prisma as unknown as PrismaService,
      { record: vi.fn() } as unknown as AuditService,
    );

    await expect(repository.claimTicket('T-1', 'U12')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(transaction.conversation.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'CHAT-1',
        status: { in: ['AI_ACTIVE', 'WAITING_FOR_MANAGER', 'MANAGER_ACTIVE'] },
        OR: [{ assignedManagerId: null }, { assignedManagerId: 'U12' }],
      },
      data: { status: 'MANAGER_ACTIVE', assignedManagerId: 'U12' },
    });
    expect(transaction.ticket.updateMany).not.toHaveBeenCalled();
  });

  it('lets the same manager handle another ticket in the same conversation', async () => {
    const transaction = {
      ticket: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'T-2',
          status: 'OPEN',
          assignedTo: null,
          conversationId: 'CHAT-1',
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      conversation: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      $transaction: vi.fn((callback: (tx: unknown) => unknown) =>
        callback(transaction),
      ),
    };
    const audit = { record: vi.fn() };
    const repository = new HandoffRepository(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(repository.claimTicket('T-2', 'U8')).resolves.toEqual({
      id: 'T-2',
      conversationId: 'CHAT-1',
    });
    expect(transaction.conversation.updateMany).toHaveBeenCalled();
    expect(transaction.ticket.updateMany).toHaveBeenCalledWith({
      where: { id: 'T-2', status: 'OPEN', assignedTo: null },
      data: { status: 'IN_PROGRESS', assignedTo: 'U8' },
    });
    expect(audit.record).toHaveBeenCalledWith(transaction, expect.objectContaining({
      action: 'HANDOFF_CLAIMED',
      actorId: 'U8',
    }));
  });

  it('keeps the conversation in manager mode when another ticket is still in progress', async () => {
    const transaction = {
      ticket: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'T-1',
          status: 'IN_PROGRESS',
          assignedTo: 'U8',
          conversationId: 'CHAT-1',
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findFirst: vi.fn().mockResolvedValue({ assignedTo: 'U8' }),
      },
      conversation: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn(),
      },
      message: { create: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn((callback: (tx: unknown) => unknown) =>
        callback(transaction),
      ),
    };
    const audit = { record: vi.fn() };
    const repository = new HandoffRepository(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(repository.resolveTicket('T-1', 'U8')).resolves.toEqual({
      id: 'T-1',
      alreadyResolved: false,
    });
    expect(transaction.conversation.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'CHAT-1',
        status: { in: ['AI_ACTIVE', 'WAITING_FOR_MANAGER', 'MANAGER_ACTIVE'] },
        OR: [{ assignedManagerId: null }, { assignedManagerId: 'U8' }],
      },
      data: { status: 'MANAGER_ACTIVE', assignedManagerId: 'U8' },
    });
    expect(transaction.conversation.update).toHaveBeenCalledWith({
      where: { id: 'CHAT-1' },
      data: { status: 'MANAGER_ACTIVE', assignedManagerId: 'U8' },
    });
    expect(transaction.message.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        text: 'Обращение закрыто. Менеджер продолжит работу по остальным обращениям.',
      }),
    }));
  });
});
