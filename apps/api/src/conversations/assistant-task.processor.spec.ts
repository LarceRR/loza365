import { ServiceUnavailableException } from '@nestjs/common';
import { AssistantOrchestrator } from '../assistant/assistant-orchestrator.js';
import { ConversationsRepository } from './conversations.repository.js';
import { AssistantTaskProcessor } from './assistant-task.processor.js';
import { ConversationsGateway } from './conversations.gateway.js';

describe('AssistantTaskProcessor', () => {
  const claimedTask = {
    id: '00000000-0000-4000-8000-000000000001',
    conversationId: 'CHAT-1',
    messageId: 'MESSAGE-1',
    profileId: 'U1',
    attempts: 1,
    maxAttempts: 3,
    lockToken: '00000000-0000-4000-8000-000000000002',
  };

  it('processes a claimed task and commits the assistant reply', async () => {
    const reply = {
      text: 'Здравствуйте! Чем могу помочь?',
      sources: [],
    };
    const repository = {
      claimNextAssistantTask: vi.fn().mockResolvedValue(claimedTask),
      getAssistantTask: vi.fn().mockResolvedValue({ id: claimedTask.id, status: 'PROCESSING', attempts: 1, maxAttempts: 3, availableAt: new Date().toISOString(), lastErrorCode: null }),
      getAssistantHistory: vi.fn().mockResolvedValue([
        { role: 'USER', text: 'Здравствуйте' },
      ]),
      completeAssistantTask: vi.fn().mockResolvedValue({ task: { id: claimedTask.id, status: 'COMPLETED', attempts: 1, maxAttempts: 3, availableAt: new Date().toISOString(), lastErrorCode: null }, message: { id: 'ASSISTANT-MESSAGE', role: 'ASSISTANT' } }),
      retryOrFailAssistantTask: vi.fn(),
    };
    const assistant = { respond: vi.fn().mockResolvedValue(reply) };
    const processor = new AssistantTaskProcessor(
      repository as unknown as ConversationsRepository,
      assistant as unknown as AssistantOrchestrator,
      { publishTask: vi.fn(), publishMessage: vi.fn() } as unknown as ConversationsGateway,
    );

    await processor.processNext();

    expect(repository.getAssistantHistory).toHaveBeenCalledWith(
      'CHAT-1',
      'MESSAGE-1',
    );
    expect(assistant.respond).toHaveBeenCalledWith(
      { profileId: 'U1', conversationId: 'CHAT-1', assistantTaskId: claimedTask.id },
      [{ role: 'USER', text: 'Здравствуйте' }],
    );
    expect(repository.completeAssistantTask).toHaveBeenCalledWith(
      claimedTask,
      reply,
    );
    expect(repository.retryOrFailAssistantTask).not.toHaveBeenCalled();
  });

  it('schedules a retry when the assistant provider is unavailable', async () => {
    const repository = {
      claimNextAssistantTask: vi.fn().mockResolvedValue(claimedTask),
      getAssistantTask: vi.fn().mockResolvedValue({ id: claimedTask.id, status: 'PROCESSING', attempts: 1, maxAttempts: 3, availableAt: new Date().toISOString(), lastErrorCode: null }),
      getAssistantHistory: vi.fn().mockResolvedValue([]),
      completeAssistantTask: vi.fn(),
      retryOrFailAssistantTask: vi.fn().mockResolvedValue({ task: { id: claimedTask.id, status: 'RETRYING', attempts: 1, maxAttempts: 3, availableAt: new Date().toISOString(), lastErrorCode: 'ASSISTANT_UNAVAILABLE' }, message: null }),
    };
    const assistant = {
      respond: vi.fn().mockRejectedValue(
        new ServiceUnavailableException('provider unavailable'),
      ),
    };
    const processor = new AssistantTaskProcessor(
      repository as unknown as ConversationsRepository,
      assistant as unknown as AssistantOrchestrator,
      { publishTask: vi.fn(), publishMessage: vi.fn() } as unknown as ConversationsGateway,
    );

    await processor.processNext();

    expect(repository.retryOrFailAssistantTask).toHaveBeenCalledWith(
      claimedTask,
      2_000,
    );
    expect(repository.completeAssistantTask).not.toHaveBeenCalled();
  });

  it('marks a recovered task as failed after the attempt limit', async () => {
    const exhaustedTask = { ...claimedTask, attempts: 4, maxAttempts: 3 };
    const failedTask = {
      id: exhaustedTask.id,
      status: 'FAILED',
      attempts: 4,
      maxAttempts: 3,
      availableAt: new Date().toISOString(),
      lastErrorCode: 'ASSISTANT_UNAVAILABLE',
    };
    const failedMessage = {
      id: 'ASSISTANT-ERROR-MESSAGE',
      role: 'ASSISTANT',
    };
    const realtime = { publishTask: vi.fn(), publishMessage: vi.fn() };
    const repository = {
      claimNextAssistantTask: vi.fn().mockResolvedValue(exhaustedTask),
      getAssistantTask: vi.fn().mockResolvedValue({ id: exhaustedTask.id, status: 'PROCESSING', attempts: 4, maxAttempts: 3, availableAt: new Date().toISOString(), lastErrorCode: null }),
      getAssistantHistory: vi.fn(),
      completeAssistantTask: vi.fn(),
      retryOrFailAssistantTask: vi.fn().mockResolvedValue({ task: failedTask, message: failedMessage }),
    };
    const assistant = { respond: vi.fn() };
    const handoff = { requestFromSystem: vi.fn().mockResolvedValue({ message: null }) };
    const processor = new AssistantTaskProcessor(
      repository as unknown as ConversationsRepository,
      assistant as unknown as AssistantOrchestrator,
      realtime as unknown as ConversationsGateway,
      handoff as never,
    );

    await processor.processNext();

    expect(repository.retryOrFailAssistantTask).toHaveBeenCalledWith(
      exhaustedTask,
      0,
    );
    expect(handoff.requestFromSystem).toHaveBeenCalledWith({
      profileId: exhaustedTask.profileId,
      conversationId: exhaustedTask.conversationId,
      summary: 'Ассистент временно недоступен',
      facts: [
        'Ассистент не смог подготовить ответ после повторных попыток.',
        'Сообщение клиента сохранено в диалоге.',
      ],
      openQuestion: 'Проверить доступность ассистента и ответить клиенту.',
      priority: 'URGENT',
    });
    expect(assistant.respond).not.toHaveBeenCalled();
    expect(realtime.publishMessage).toHaveBeenCalledWith(
      exhaustedTask.conversationId,
      failedMessage,
    );
    expect(realtime.publishTask).toHaveBeenCalledWith(
      exhaustedTask.conversationId,
      failedTask,
    );
    expect(realtime.publishTask).toHaveBeenCalledTimes(2);
    expect(realtime.publishMessage.mock.invocationCallOrder[0]).toBeLessThan(
      realtime.publishTask.mock.invocationCallOrder[1],
    );
  });
});
