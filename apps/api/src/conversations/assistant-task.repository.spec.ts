import { PrismaService } from '../prisma/prisma.service.js';
import { AssistantTaskRepository } from './assistant-task.repository.js';

describe('AssistantTaskRepository.claimNextAssistantTask', () => {
  it('claims the oldest eligible task with a database lock token and SKIP LOCKED', async () => {
    const claimed = {
      id: 'TASK-1',
      conversationId: 'CHAT-1',
      messageId: 'MESSAGE-1',
      profileId: 'U1',
      attempts: 1,
      maxAttempts: 3,
      lockToken: '00000000-0000-4000-8000-000000000001',
    };
    const prisma = {
      $queryRawUnsafe: vi.fn().mockResolvedValue([claimed]),
    };
    const repository = new AssistantTaskRepository(prisma as unknown as PrismaService);

    const result = await repository.claimNextAssistantTask();

    expect(result).toEqual(claimed);
    const [query, token] = prisma.$queryRawUnsafe.mock.calls[0];
    expect(query).toContain('FOR UPDATE OF task SKIP LOCKED');
    expect(query).toContain('ORDER BY source_message."sequence" ASC');
    expect(query).toContain('task."lock_token" = $1::uuid');
    expect(token).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('returns null when there are no eligible tasks', async () => {
    const prisma = { $queryRawUnsafe: vi.fn().mockResolvedValue([]) };
    const repository = new AssistantTaskRepository(prisma as unknown as PrismaService);

    await expect(repository.claimNextAssistantTask()).resolves.toBeNull();
  });

  it('treats a uniqueness race as an empty claim and rethrows unrelated errors', async () => {
    const uniquePrisma = {
      $queryRawUnsafe: vi.fn().mockRejectedValue({ code: 'P2002' }),
    };
    const uniqueRepository = new AssistantTaskRepository(uniquePrisma as unknown as PrismaService);
    await expect(uniqueRepository.claimNextAssistantTask()).resolves.toBeNull();

    const failure = new Error('database unavailable');
    const failingPrisma = {
      $queryRawUnsafe: vi.fn().mockRejectedValue(failure),
    };
    const failingRepository = new AssistantTaskRepository(failingPrisma as unknown as PrismaService);
    await expect(failingRepository.claimNextAssistantTask()).rejects.toBe(failure);
  });
});

describe('AssistantTaskRepository.completeAssistantTask', () => {
  const task = {
    id: 'TASK-1',
    conversationId: 'CHAT-1',
    messageId: 'MESSAGE-1',
    profileId: 'U1',
    attempts: 1,
    maxAttempts: 3,
    lockToken: '00000000-0000-4000-8000-000000000001',
  };

  function createTransaction(updateCount = 1) {
    const completedTask = {
      id: task.id,
      status: 'COMPLETED',
      attempts: 1,
      maxAttempts: 3,
      availableAt: new Date('2026-12-16T10:00:00.000Z'),
      lastErrorCode: null,
    };
    const transaction = {
      conversation: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      assistantTask: {
        updateMany: vi.fn().mockResolvedValue({ count: updateCount }),
        findUnique: vi.fn().mockResolvedValue(completedTask),
      },
      message: {
        create: vi.fn().mockResolvedValue({
          id: 'ASSISTANT-MESSAGE',
          sequence: 2n,
          role: 'ASSISTANT',
          text: 'Проверил информацию.',
          sentAt: new Date('2026-12-16T10:00:00.000Z'),
          meta: { sources: [] },
          assistantTask: completedTask,
        }),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (tx: unknown) => unknown) => callback(transaction)),
    };
    return { transaction, prisma };
  }

  it('commits task completion and the assistant message in one transaction', async () => {
    const { transaction, prisma } = createTransaction();
    const repository = new AssistantTaskRepository(prisma as unknown as PrismaService);
    const reply = { text: 'Проверил информацию.', sources: [] };

    const result = await repository.completeAssistantTask(task, reply);

    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(transaction.conversation.updateMany).toHaveBeenCalledWith({
      where: { id: task.conversationId, status: 'AI_ACTIVE' },
      data: { status: 'AI_ACTIVE' },
    });
    expect(transaction.assistantTask.updateMany).toHaveBeenCalledWith({
      where: { id: task.id, status: 'PROCESSING', lockToken: task.lockToken },
      data: {
        status: 'COMPLETED',
        lockedAt: null,
        lockToken: null,
        lastErrorCode: null,
      },
    });
    expect(transaction.message.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        conversationId: task.conversationId,
        role: 'ASSISTANT',
        text: reply.text,
      }),
    }));
    expect(result?.task.status).toBe('COMPLETED');
    expect(result?.message.sequence).toBe('2');
  });

  it('does not publish a reply when the task lock has been lost', async () => {
    const { transaction, prisma } = createTransaction(0);
    const repository = new AssistantTaskRepository(prisma as unknown as PrismaService);

    const result = await repository.completeAssistantTask(task, {
      text: 'Ответ',
      sources: [],
    });

    expect(result).toBeNull();
    expect(transaction.message.create).not.toHaveBeenCalled();
  });

  it('does not create an assistant reply after the conversation has been handed to a manager', async () => {
    const { transaction, prisma } = createTransaction();
    transaction.conversation.updateMany.mockResolvedValue({ count: 0 });
    const repository = new AssistantTaskRepository(prisma as unknown as PrismaService);

    const result = await repository.completeAssistantTask(task, {
      text: 'Ответ',
      sources: [],
    });

    expect(result).toBeNull();
    expect(transaction.message.create).not.toHaveBeenCalled();
  });
});

describe('AssistantTaskRepository.retryOrFailAssistantTask', () => {
  const baseTask = {
    id: 'TASK-1',
    conversationId: 'CHAT-1',
    messageId: 'MESSAGE-1',
    profileId: 'U1',
    attempts: 1,
    maxAttempts: 3,
    lockToken: '00000000-0000-4000-8000-000000000001',
  };

  it('schedules a retry without creating a failure message before the attempt limit', async () => {
    const transaction = {
      conversation: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      assistantTask: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({
          id: baseTask.id,
          status: 'RETRYING',
          attempts: 1,
          maxAttempts: 3,
          availableAt: new Date(),
          lastErrorCode: 'ASSISTANT_UNAVAILABLE',
        }),
      },
      pendingAction: { updateMany: vi.fn() },
      message: { create: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (tx: unknown) => unknown) => callback(transaction)),
    };
    const repository = new AssistantTaskRepository(prisma as unknown as PrismaService);

    const result = await repository.retryOrFailAssistantTask(baseTask, 2_000);

    expect(transaction.assistantTask.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: baseTask.id, status: 'PROCESSING', lockToken: baseTask.lockToken },
      data: expect.objectContaining({
        status: 'RETRYING',
        lockedAt: null,
        lockToken: null,
        lastErrorCode: 'ASSISTANT_UNAVAILABLE',
      }),
    }));
    expect(transaction.pendingAction.updateMany).not.toHaveBeenCalled();
    expect(transaction.message.create).not.toHaveBeenCalled();
    expect(result?.task.status).toBe('RETRYING');
    expect(result?.message).toBeNull();
  });

  it('fails pending actions and persists the final assistant error message at the attempt limit', async () => {
    const exhaustedTask = { ...baseTask, attempts: 3 };
    const transaction = {
      conversation: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      assistantTask: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({
          id: exhaustedTask.id,
          status: 'FAILED',
          attempts: 3,
          maxAttempts: 3,
          availableAt: new Date(),
          lastErrorCode: 'ASSISTANT_UNAVAILABLE',
        }),
      },
      pendingAction: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      message: {
        create: vi.fn().mockResolvedValue({
          id: 'FAILED-MESSAGE',
          sequence: 5n,
          role: 'ASSISTANT',
          text: 'Не удалось получить ответ.',
          sentAt: new Date(),
          meta: { taskId: exhaustedTask.id, deliveryStatus: 'FAILED' },
          assistantTask: null,
        }),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (tx: unknown) => unknown) => callback(transaction)),
    };
    const repository = new AssistantTaskRepository(prisma as unknown as PrismaService);

    const result = await repository.retryOrFailAssistantTask(exhaustedTask, 30_000);

    expect(transaction.pendingAction.updateMany).toHaveBeenCalledWith({
      where: { sourceTaskId: exhaustedTask.id, status: 'PENDING' },
      data: { status: 'FAILED' },
    });
    expect(transaction.message.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        role: 'ASSISTANT',
        meta: { taskId: exhaustedTask.id, deliveryStatus: 'FAILED' },
      }),
    }));
    expect(result?.task.status).toBe('FAILED');
    expect(result?.message).toMatchObject({ sequence: '5' });
  });
});
