import { ConversationsRepository } from './conversations.repository.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('ConversationsRepository.enqueueUserMessage', () => {
  const input = {
    conversationId: 'CHAT-1',
    senderId: 'U1',
    text: 'Нужна помощь',
    clientMessageId: '00000000-0000-4000-8000-000000000001',
  };

  function createRepository(
    conversationUpdates: { count: number }[],
    task: unknown = null,
  ) {
    const tx = {
      message: {
        create: vi.fn().mockResolvedValue({
          id: 'MESSAGE-1',
          sequence: 1n,
          role: 'USER',
          text: input.text,
          sentAt: new Date('2026-12-14T10:00:00.000Z'),
          meta: null,
        }),
      },
      conversation: {
        updateMany: vi.fn().mockImplementation(async () => conversationUpdates.shift()),
      },
      assistantTask: {
        create: vi.fn().mockResolvedValue(task),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (transaction: unknown) => unknown) =>
        callback(tx),
      ),
    };
    return {
      repository: new ConversationsRepository(prisma as unknown as PrismaService),
      tx,
    };
  }

  it('does not queue assistant work while waiting for a manager', async () => {
    const { repository, tx } = createRepository([{ count: 0 }, { count: 1 }]);

    const result = await repository.enqueueUserMessage(input);

    expect(tx.conversation.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: 'CHAT-1', status: 'AI_ACTIVE' },
      data: { status: 'AI_ACTIVE' },
    });
    expect(tx.conversation.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'CHAT-1', status: 'WAITING_FOR_MANAGER' },
      data: { status: 'WAITING_FOR_MANAGER' },
    });
    expect(tx.assistantTask.create).not.toHaveBeenCalled();
    expect(result.task).toBeNull();
    expect(result.message.sequence).toBe('1');
  });

  it('queues assistant work only after locking an AI_ACTIVE conversation', async () => {
    const task = {
      id: 'TASK-1',
      status: 'QUEUED',
      attempts: 0,
      maxAttempts: 3,
      availableAt: new Date('2026-12-14T10:00:00.000Z'),
      lastErrorCode: null,
    };
    const { repository, tx } = createRepository([{ count: 1 }], task);

    const result = await repository.enqueueUserMessage(input);

    expect(tx.conversation.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.assistantTask.create).toHaveBeenCalledWith({
      data: { conversationId: 'CHAT-1', messageId: 'MESSAGE-1' },
      select: {
        id: true,
        status: true,
        attempts: true,
        maxAttempts: true,
        availableAt: true,
        lastErrorCode: true,
      },
    });
    expect(result.task).toEqual(task);
  });


  it('stores the selected questionnaire option with the user message', async () => {
    const { repository, tx } = createRepository([{ count: 1 }], null);
    const questionnaireAnswer = {
      questionnaireId: 'email-choice',
      question: 'Какую почту нужно изменить?',
      selections: [{ id: 'delivery_or_gift_email', label: 'Почту для доставки или подарка' }],
    };

    await repository.enqueueUserMessage({ ...input, questionnaireAnswer });

    expect(tx.message.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        conversationId: input.conversationId,
        senderId: input.senderId,
        text: input.text,
        meta: {
          questionnaireAnswer,
        },
      }),
      select: expect.any(Object),
    });
  });

  it('rolls back a message if the conversation has already been closed', async () => {
    const { repository, tx } = createRepository([{ count: 0 }, { count: 0 }, { count: 0 }]);

    await expect(repository.enqueueUserMessage(input)).rejects.toThrow(
      'Conversation is no longer active',
    );
    expect(tx.assistantTask.create).not.toHaveBeenCalled();
  });
});

describe('ConversationsRepository.findOrCreateActiveForProfile', () => {
  it('locks the profile while finding or creating its active conversation', async () => {
    const calls: string[] = [];
    const conversation = {
      id: 'CHAT-1',
      profileId: 'U1',
      status: 'AI_ACTIVE',
      messages: [],
    };
    const tx = {
      $queryRawUnsafe: vi.fn(async () => { calls.push('lock'); return []; }),
      conversation: {
        findFirst: vi.fn(async () => { calls.push('find'); return null; }),
        create: vi.fn(async () => { calls.push('create'); return conversation; }),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const repository = new ConversationsRepository(prisma as any);

    const result = await repository.findOrCreateActiveForProfile(conversation.profileId);

    expect(result.id).toBe('CHAT-1');
    expect(calls).toEqual(['lock', 'find', 'create']);
    expect(tx.$queryRawUnsafe).toHaveBeenCalledWith(
      'SELECT "id" FROM "profiles" WHERE "id" = $1::varchar(40) FOR UPDATE',
      conversation.profileId,
    );
  });
});


describe('ConversationsRepository.createWelcomeMessage', () => {
  it('stores the proactive welcome with the assistant role and an explicit origin marker', async () => {
    const questionnaire = {
      id: 'welcome-actions',
      question: 'Чем помочь?',
      selectionMode: 'single' as const,
      options: [
        { id: 'order', label: 'Статус заказа', description: 'Проверить состояние заказа.' },
        { id: 'certificate', label: 'Сертификат', description: 'Посмотреть данные сертификата.' },
      ],
    };
    const createdAt = new Date('2026-12-15T10:00:00.000Z');
    const prisma = {
      message: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'CHAT-1',
          sequence: 1n,
          role: 'ASSISTANT',
          text: 'Здравствуйте! Помогу разобраться с заказом.',
          sentAt: createdAt,
          meta: { questionnaire, proactive: true },
        }),
      },
    };
    const repository = new ConversationsRepository(prisma as unknown as PrismaService);

    const message = await repository.createWelcomeMessage(
      'CHAT-1',
      'Здравствуйте! Помогу разобраться с заказом.',
      questionnaire,
    );

    expect(prisma.message.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({
        id: 'CHAT-1',
        conversationId: 'CHAT-1',
        role: 'ASSISTANT',
        meta: { questionnaire, proactive: true },
      })],
      skipDuplicates: true,
    });
    expect(prisma.message.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: 'CHAT-1' },
      select: expect.any(Object),
    });
    expect(message.role).toBe('ASSISTANT');
    expect(message.meta).toEqual({ questionnaire, proactive: true });
  });

  it('returns the canonical welcome when another request inserted it first', async () => {
    const questionnaire = {
      id: 'welcome-actions',
      question: 'Чем помочь?',
      selectionMode: 'single' as const,
      options: [{ id: 'order', label: 'Статус заказа', description: 'Проверить состояние заказа.' }],
    };
    const existing = {
      id: 'CHAT-1',
      sequence: 1n,
      role: 'ASSISTANT',
      text: 'Уже сохранённое приветствие.',
      sentAt: new Date('2026-12-15T10:00:00.000Z'),
      meta: { questionnaire, proactive: true },
    };
    const prisma = {
      message: {
        createMany: vi.fn().mockResolvedValue({ count: 0 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue(existing),
      },
    };
    const repository = new ConversationsRepository(prisma as unknown as PrismaService);

    const result = await repository.createWelcomeMessage(
      'CHAT-1',
      'Новый вариант приветствия.',
      questionnaire,
    );

    expect(prisma.message.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ id: 'CHAT-1', text: 'Новый вариант приветствия.' })],
      skipDuplicates: true,
    });
    expect(prisma.message.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: 'CHAT-1' },
      select: expect.any(Object),
    });
    expect(result.id).toBe(existing.id);
    expect(result.text).toBe(existing.text);
    expect(result.meta).toEqual(existing.meta);
  });
});

describe('ConversationsRepository.getAssistantHistory', () => {
  it('includes the proactive assistant welcome as assistant context for later replies', async () => {
    const prisma = {
      message: {
        findFirst: vi.fn().mockResolvedValue({ sequence: 2n }),
        findMany: vi.fn().mockResolvedValue([
          {
            role: 'USER',
            text: 'Почту для доставки или подарка',
            meta: {
              questionnaireAnswer: {
                questionnaireId: 'email-question',
                question: 'Какую почту нужно изменить?',
                selections: [{ id: 'delivery', label: 'Почту для доставки или подарка' }],
              },
            },
          },
          {
            role: 'ASSISTANT',
            text: 'Уточните, какую почту нужно изменить.',
            meta: {
              questionnaire: {
                id: 'email-question',
                question: 'Какую почту нужно изменить?',
                selectionMode: 'single',
                options: [
                  { id: 'login', label: 'Почту для входа', description: 'Изменить адрес для входа в аккаунт.' },
                  { id: 'delivery', label: 'Почту для доставки или подарка', description: 'Изменить адрес заказа или получателя подарка.' },
                ],
              },
            },
          },
        ]),
      },
    };
    const repository = new ConversationsRepository(prisma as unknown as PrismaService);

    const history = await repository.getAssistantHistory('CHAT-1', 'MESSAGE-3');
    expect(history).toEqual([
      {
        role: 'ASSISTANT',
        text: 'Уточните, какую почту нужно изменить.\n[Карточка вариантов, показанная клиенту]\nВопрос: Какую почту нужно изменить?\nВарианты: Почту для входа; Почту для доставки или подарка',
      },
      {
        role: 'USER',
        text: 'Почту для доставки или подарка',
        questionnaireAnswer: {
          questionnaireId: 'email-question',
          question: 'Какую почту нужно изменить?',
          selections: [{ id: 'delivery', label: 'Почту для доставки или подарка' }],
        },
      },
    ]);
    const assistantRespond = (messages: {
      role: 'USER' | 'MANAGER' | 'ASSISTANT';
      text: string;
    }[]) => messages;
    expect(assistantRespond(history)).toHaveLength(2);
    expect(prisma.message.findMany).toHaveBeenCalledWith({
      where: { conversationId: 'CHAT-1', sequence: { lte: 2n } },
      orderBy: { sequence: 'desc' },
      take: 100,
      select: { role: true, text: true, meta: true },
    });
  });
});
