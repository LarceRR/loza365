import { ServiceUnavailableException } from '@nestjs/common';
import { AssistantOrchestrator } from '../assistant/assistant-orchestrator.js';
import { ConversationsRepository } from './conversations.repository.js';
import { AssistantTaskRepository } from './assistant-task.repository.js';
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

  function createProcessor(input: {
    task?: typeof claimedTask;
    history?: { role: 'USER' | 'MANAGER' | 'ASSISTANT'; text: string }[];
    reply?: { text: string; sources: unknown[] };
    error?: Error;
    completed?: unknown;
    retryResult?: unknown;
    handoff?: { requestFromSystem: ReturnType<typeof vi.fn> };
  }) {
    const task = input.task ?? claimedTask;
    const queue = {
      claimNextAssistantTask: vi.fn().mockResolvedValue(task),
      completeAssistantTask: vi.fn().mockResolvedValue(input.completed ?? null),
      retryOrFailAssistantTask: vi.fn().mockResolvedValue(input.retryResult ?? null),
    };
    const conversations = {
      getAssistantTask: vi.fn().mockResolvedValue({
        id: task.id,
        status: 'PROCESSING',
        attempts: task.attempts,
        maxAttempts: task.maxAttempts,
        availableAt: new Date().toISOString(),
        lastErrorCode: null,
      }),
      getAssistantHistory: vi.fn().mockResolvedValue(input.history ?? []),
    };
    const assistant = {
      respond: input.error
        ? vi.fn().mockRejectedValue(input.error)
        : vi.fn().mockResolvedValue(input.reply ?? { text: 'Ответ', sources: [] }),
    };
    const realtime = { publishTask: vi.fn(), publishMessage: vi.fn() };
    const processor = new AssistantTaskProcessor(
      queue as unknown as AssistantTaskRepository,
      conversations as unknown as ConversationsRepository,
      assistant as unknown as AssistantOrchestrator,
      realtime as unknown as ConversationsGateway,
      input.handoff as never,
    );
    return { processor, queue, conversations, assistant, realtime };
  }

  it('loads the conversation history and commits the assistant reply through the task repository', async () => {
    const reply = {
      text: 'Здравствуйте! Чем могу помочь?',
      sources: [],
    };
    const completed = {
      task: {
        id: claimedTask.id,
        status: 'COMPLETED',
        attempts: 1,
        maxAttempts: 3,
        availableAt: new Date().toISOString(),
        lastErrorCode: null,
      },
      message: { id: 'ASSISTANT-MESSAGE', role: 'ASSISTANT' },
    };
    const { processor, queue, conversations, assistant } = createProcessor({
      history: [{ role: 'USER', text: 'Здравствуйте' }],
      reply,
      completed,
    });

    await processor.processNext();

    expect(queue.claimNextAssistantTask).toHaveBeenCalledOnce();
    expect(conversations.getAssistantHistory).toHaveBeenCalledWith(
      'CHAT-1',
      'MESSAGE-1',
    );
    expect(assistant.respond).toHaveBeenCalledWith(
      { profileId: 'U1', conversationId: 'CHAT-1', assistantTaskId: claimedTask.id },
      [{ role: 'USER', text: 'Здравствуйте' }],
    );
    expect(queue.completeAssistantTask).toHaveBeenCalledWith(claimedTask, reply);
    expect(queue.retryOrFailAssistantTask).not.toHaveBeenCalled();
  });

  it('schedules a retry when the assistant provider is unavailable', async () => {
    const { processor, queue, assistant } = createProcessor({
      error: new ServiceUnavailableException('provider unavailable'),
      retryResult: {
        task: {
          id: claimedTask.id,
          status: 'RETRYING',
          attempts: 1,
          maxAttempts: 3,
          availableAt: new Date().toISOString(),
          lastErrorCode: 'ASSISTANT_UNAVAILABLE',
        },
        message: null,
      },
    });

    await processor.processNext();

    expect(queue.retryOrFailAssistantTask).toHaveBeenCalledWith(claimedTask, 2_000);
    expect(queue.completeAssistantTask).not.toHaveBeenCalled();
    expect(assistant.respond).toHaveBeenCalledOnce();
  });

  it('marks a recovered task as failed after the attempt limit and requests manager handoff', async () => {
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
    const handoff = { requestFromSystem: vi.fn().mockResolvedValue({ message: null }) };
    const { processor, queue, assistant, realtime } = createProcessor({
      task: exhaustedTask,
      retryResult: { task: failedTask, message: failedMessage },
      handoff,
    });

    await processor.processNext();

    expect(queue.retryOrFailAssistantTask).toHaveBeenCalledWith(exhaustedTask, 0);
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

  it('publishes the authoritative task state when another transaction completes it without a new notice', async () => {
    const completedTask = {
      id: claimedTask.id,
      status: 'COMPLETED',
      attempts: 1,
      maxAttempts: 3,
      availableAt: '2026-12-17T12:00:00.000Z',
      lastErrorCode: null,
    };
    const { processor, conversations, realtime, queue } = createProcessor({
      reply: { text: 'Данные требуют проверки.', sources: [] },
    });
    conversations.getAssistantTask
      .mockResolvedValueOnce({ ...completedTask, status: 'PROCESSING' })
      .mockResolvedValueOnce(completedTask);

    await processor.processNext();

    expect(queue.completeAssistantTask).toHaveBeenCalledOnce();
    expect(realtime.publishMessage).not.toHaveBeenCalled();
    expect(realtime.publishTask).toHaveBeenCalledTimes(2);
    expect(realtime.publishTask).toHaveBeenLastCalledWith(
      claimedTask.conversationId,
      completedTask,
    );
    expect(conversations.getAssistantTask).toHaveBeenCalledTimes(2);
  });

  it('publishes the persisted handoff notice and terminal task state after handoff completes the task', async () => {
    const handoffNotice = {
      id: 'SYSTEM-MESSAGE-51',
      sequence: '12',
      role: 'SYSTEM',
      text: 'Ваш вопрос передан менеджеру.',
      sentAt: new Date('2026-12-17T09:00:00.000Z'),
      meta: { type: 'HANDOFF_CREATED', ticketNumber: 51 },
    };
    const completedTask = {
      id: claimedTask.id,
      status: 'COMPLETED',
      attempts: 1,
      maxAttempts: 3,
      availableAt: '2026-12-17T09:00:00.000Z',
      lastErrorCode: null,
    };
    const reply = {
      text: 'Обращение передано менеджеру №51.',
      sources: [],
      handoffNotice,
    };
    const { processor, conversations, realtime, queue } = createProcessor({ reply });
    conversations.getAssistantTask
      .mockResolvedValueOnce({
        ...completedTask,
        status: 'PROCESSING',
      })
      .mockResolvedValueOnce(completedTask);

    await processor.processNext();

    expect(queue.completeAssistantTask).toHaveBeenCalledWith(claimedTask, reply);
    expect(queue.retryOrFailAssistantTask).not.toHaveBeenCalled();
    expect(realtime.publishMessage).toHaveBeenCalledOnce();
    expect(realtime.publishMessage).toHaveBeenCalledWith(
      claimedTask.conversationId,
      handoffNotice,
    );
    expect(realtime.publishTask).toHaveBeenLastCalledWith(
      claimedTask.conversationId,
      completedTask,
    );
    expect(conversations.getAssistantTask).toHaveBeenCalledTimes(2);
    expect(realtime.publishMessage.mock.invocationCallOrder[0]).toBeLessThan(
      realtime.publishTask.mock.invocationCallOrder[1],
    );
  });

});
