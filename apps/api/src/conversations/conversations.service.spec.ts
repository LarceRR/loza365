import { Test } from '@nestjs/testing';
import { ConversationsRepository } from './conversations.repository.js';
import { ConversationsService } from './conversations.service.js';
import { ConversationsGateway } from './conversations.gateway.js';
import { HandoffService } from '../handoff/handoff.service.js';
import { ToolRegistry } from '../assistant/tool-registry.js';

describe('ConversationsService', () => {
  const profile = {
    profileId: 'U6',
    fullName: 'Клиент',
    role: 'CLIENT' as const,
  };

  it('creates a prebuilt welcome questionnaire for a new conversation', async () => {
    const questionnaire = {
      id: 'welcome-question',
      question: 'С чего начнём?',
      selectionMode: 'single' as const,
      options: [
        { id: 'photos', label: 'Проверить фото', description: 'Разобраться, почему фотографии не отображаются.' },
        { id: 'order', label: 'Статус заказа', description: 'Узнать текущий статус и этап выполнения заказа.' },
        { id: 'certificate', label: 'Сертификат', description: 'Посмотреть сведения о вашем сертификате.' },
        { id: 'manager', label: 'Связаться с менеджером', description: 'Передать вопрос сотруднику службы поддержки.' },
      ],
    };
    const welcome = {
      id: 'CHAT-99',
      role: 'SYSTEM',
      text: 'Здравствуйте! Помогу разобраться с сертификатом, заказом или фотографиями.',
      meta: { questionnaire },
    };
    const repository = {
      findOrCreateActiveForProfile: vi.fn().mockResolvedValue({
        id: 'CHAT-99',
        status: 'AI_ACTIVE',
        messages: [],
      }),
      createWelcomeMessage: vi.fn().mockResolvedValue(welcome),
    };
    const tools = {
      execute: vi.fn().mockResolvedValue({
        data: { status: 'ready', questionnaire },
      }),
    };
    const service = new ConversationsService(
      repository as unknown as ConversationsRepository,
      { publishMessage: vi.fn(), publishTask: vi.fn() } as unknown as ConversationsGateway,
      { requestFromClient: vi.fn() } as unknown as HandoffService,
      tools as unknown as ToolRegistry,
    );

    const result = await service.getCurrent(profile);

    expect(tools.execute).toHaveBeenCalledWith(
      { profileId: 'U6', conversationId: 'CHAT-99' },
      'questionnaire',
      expect.any(String),
    );
    expect(JSON.parse(tools.execute.mock.calls[0][2])).toMatchObject({
      question: 'С чего начнём?',
      selectionMode: 'single',
      options: [
        { id: 'photos', label: 'Проверить фото', description: 'Разобраться, почему фотографии не отображаются.' },
        { id: 'order', label: 'Статус заказа', description: 'Узнать текущий статус и этап выполнения заказа.' },
        { id: 'certificate', label: 'Сертификат', description: 'Посмотреть сведения о вашем сертификате.' },
        { id: 'manager', label: 'Связаться с менеджером', description: 'Передать вопрос сотруднику службы поддержки.' },
      ],
    });
    expect(repository.createWelcomeMessage).toHaveBeenCalledWith(
      'CHAT-99',
      welcome.text,
      questionnaire,
    );
    expect(result.messages).toEqual([welcome]);
    expect(result).not.toHaveProperty('profileId');
  });

  it('creates the prebuilt greeting even when the questionnaire tool is unavailable', async () => {
    const welcome = {
      id: 'CHAT-100',
      role: 'SYSTEM',
      text: 'Здравствуйте! Помогу разобраться с сертификатом, заказом или фотографиями.',
      meta: {},
    };
    const repository = {
      findOrCreateActiveForProfile: vi.fn().mockResolvedValue({
        id: 'CHAT-100',
        status: 'AI_ACTIVE',
        messages: [],
      }),
      createWelcomeMessage: vi.fn().mockResolvedValue(welcome),
    };
    const tools = {
      execute: vi.fn().mockResolvedValue({ data: { error: 'TOOL_FAILED' } }),
    };
    const service = new ConversationsService(
      repository as unknown as ConversationsRepository,
      { publishMessage: vi.fn(), publishTask: vi.fn() } as unknown as ConversationsGateway,
      { requestFromClient: vi.fn() } as unknown as HandoffService,
      tools as unknown as ToolRegistry,
    );

    const result = await service.getCurrent(profile);

    expect(repository.createWelcomeMessage).toHaveBeenCalledWith(
      'CHAT-100',
      welcome.text,
      expect.objectContaining({
        selectionMode: 'single',
        options: expect.arrayContaining([
          { id: 'photos', label: 'Проверить фото', description: 'Разобраться, почему фотографии не отображаются.' },
          { id: 'order', label: 'Статус заказа', description: 'Узнать текущий статус и этап выполнения заказа.' },
          { id: 'certificate', label: 'Сертификат', description: 'Посмотреть сведения о вашем сертификате.' },
          { id: 'manager', label: 'Связаться с менеджером', description: 'Передать вопрос сотруднику службы поддержки.' },
        ]),
      }),
    );
    expect(result.messages).toEqual([welcome]);
  });

  it('accepts a user message and queues AI work without waiting for the model', async () => {
    const repository = {
      findOrCreateActiveForProfile: vi.fn().mockResolvedValue({
        id: 'CHAT-51',
        status: 'AI_ACTIVE',
        messages: [],
      }),
      enqueueUserMessage: vi.fn().mockResolvedValue({
        message: { id: 'message-1', role: 'USER', text: 'Нужна помощь' },
        task: { id: 'task-1', status: 'QUEUED' },
        duplicate: false,
      }),
    };
    const module = await Test.createTestingModule({
      providers: [
        ConversationsService,
        { provide: ConversationsRepository, useValue: repository },
        { provide: ConversationsGateway, useValue: { publishMessage: vi.fn(), publishTask: vi.fn() } },
        { provide: HandoffService, useValue: { requestFromClient: vi.fn() } },
        { provide: ToolRegistry, useValue: { execute: vi.fn() } },
      ],
    }).compile();

    const result = await module
      .get(ConversationsService)
      .send(profile, 'Нужна помощь', '00000000-0000-4000-8000-000000000001');

    expect(repository.enqueueUserMessage).toHaveBeenCalledWith({
      conversationId: 'CHAT-51',
      senderId: 'U6',
      text: 'Нужна помощь',
      clientMessageId: '00000000-0000-4000-8000-000000000001',
    });
    expect(result).toMatchObject({
      accepted: true,
      task: { id: 'task-1', status: 'QUEUED' },
      messages: [{ id: 'message-1' }],
    });
    await module.close();
  });

  it('creates a manager ticket when the client explicitly requests a manager', async () => {
    const handoff = {
      requestFromClient: vi.fn().mockResolvedValue({
        created: true,
        ticket: { id: 'ticket-1', number: 53, status: 'OPEN' },
        message: { id: 'handoff-message', role: 'SYSTEM' },
      }),
    };
    const realtime = { publishMessage: vi.fn(), publishTask: vi.fn() };
    const repository = {
      findOrCreateActiveForProfile: vi.fn().mockResolvedValue({
        id: 'CHAT-1',
        status: 'AI_ACTIVE',
        messages: [],
      }),
    };
    const service = new ConversationsService(
      repository as unknown as ConversationsRepository,
      realtime as unknown as ConversationsGateway,
      handoff as unknown as HandoffService,
      { execute: vi.fn() } as unknown as ToolRegistry,
    );

    const result = await service.requestManager(profile);

    expect(handoff.requestFromClient).toHaveBeenCalledWith({
      profileId: 'U6',
      conversationId: 'CHAT-1',
    });
    expect(realtime.publishMessage).toHaveBeenCalledWith('CHAT-1', {
      id: 'handoff-message',
      role: 'SYSTEM',
    });
    expect(result).toEqual({
      conversationId: 'CHAT-1',
      status: 'WAITING_FOR_MANAGER',
      created: true,
      ticketNumber: 53,
    });
  });

  it('stores the message without queueing the assistant in manager mode', async () => {
    const repository = {
      findOrCreateActiveForProfile: vi.fn().mockResolvedValue({
        id: 'CHAT-52',
        status: 'MANAGER_ACTIVE',
        messages: [],
      }),
      enqueueUserMessage: vi.fn().mockResolvedValue({
        message: { id: 'message-2', role: 'USER', text: 'Менеджер, помогите' },
        task: null,
        duplicate: false,
      }),
    };
    const module = await Test.createTestingModule({
      providers: [
        ConversationsService,
        { provide: ConversationsRepository, useValue: repository },
        { provide: ConversationsGateway, useValue: { publishMessage: vi.fn(), publishTask: vi.fn() } },
        { provide: HandoffService, useValue: { requestFromClient: vi.fn() } },
        { provide: ToolRegistry, useValue: { execute: vi.fn() } },
      ],
    }).compile();

    const result = await module
      .get(ConversationsService)
      .send(profile, 'Менеджер, помогите', '00000000-0000-4000-8000-000000000002');

    expect(repository.enqueueUserMessage).toHaveBeenCalledWith({
      conversationId: 'CHAT-52',
      senderId: 'U6',
      text: 'Менеджер, помогите',
      clientMessageId: '00000000-0000-4000-8000-000000000002',
    });
    expect(result.task).toBeNull();
    await module.close();
  });
});
