import { Test } from '@nestjs/testing';
import { ConversationsRepository } from './conversations.repository.js';
import { ConversationsService } from './conversations.service.js';
import { ConversationsGateway } from './conversations.gateway.js';

describe('ConversationsService', () => {
  const profile = {
    profileId: 'U6',
    fullName: 'Клиент',
    role: 'CLIENT' as const,
  };

  it('accepts a user message and queues AI work without waiting for the model', async () => {
    const repository = {
      findActiveForProfile: vi.fn().mockResolvedValue({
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
      enqueueAssistant: true,
    });
    expect(result).toMatchObject({
      accepted: true,
      task: { id: 'task-1', status: 'QUEUED' },
      messages: [{ id: 'message-1' }],
    });
    await module.close();
  });

  it('stores the message without queueing the assistant in manager mode', async () => {
    const repository = {
      findActiveForProfile: vi.fn().mockResolvedValue({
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
      ],
    }).compile();

    const result = await module
      .get(ConversationsService)
      .send(profile, 'Менеджер, помогите', '00000000-0000-4000-8000-000000000002');

    expect(repository.enqueueUserMessage).toHaveBeenCalledWith(
      expect.objectContaining({ enqueueAssistant: false }),
    );
    expect(result.task).toBeNull();
    await module.close();
  });
});
