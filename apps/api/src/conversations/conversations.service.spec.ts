import { Test } from '@nestjs/testing';
import { ConversationsRepository } from './conversations.repository.js';
import { ConversationsService } from './conversations.service.js';
import { AssistantOrchestrator } from '../assistant/assistant-orchestrator.js';

describe('ConversationsService', () => {
  it('stores customer messages without invoking the assistant in manager mode', async () => {
    const conversation = {
      id: 'CHAT-51',
      status: 'MANAGER_ACTIVE',
      messages: [],
    };
    const repository = {
      findActiveForProfile: vi.fn().mockResolvedValue(conversation),
      createMessage: vi.fn().mockResolvedValue({
        id: 'message-1',
        role: 'USER',
        text: 'Нужна помощь',
      }),
    };
    const assistant = { respond: vi.fn() };
    const module = await Test.createTestingModule({
      providers: [
        ConversationsService,
        { provide: ConversationsRepository, useValue: repository },
        { provide: AssistantOrchestrator, useValue: assistant },
      ],
    }).compile();

    const result = await module
      .get(ConversationsService)
      .send(
        { profileId: 'U6', fullName: 'Клиент', role: 'CLIENT' },
        'Нужна помощь',
      );

    expect(repository.findActiveForProfile).toHaveBeenCalledWith('U6');
    expect(repository.createMessage).toHaveBeenCalledWith({
      conversationId: 'CHAT-51',
      senderId: 'U6',
      role: 'USER',
      text: 'Нужна помощь',
    });
    expect(assistant.respond).not.toHaveBeenCalled();
    expect(result).toEqual({
      conversationId: 'CHAT-51',
      messages: [{ id: 'message-1', role: 'USER', text: 'Нужна помощь' }],
    });
    await module.close();
  });
});
