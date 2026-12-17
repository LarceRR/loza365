import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { AssistantOrchestrator } from '../assistant/assistant-orchestrator.js';
import { ConversationsRepository } from './conversations.repository.js';
import { AssistantTaskRepository } from './assistant-task.repository.js';
import { ConversationsGateway } from './conversations.gateway.js';
import { HandoffService } from '../handoff/handoff.service.js';
import { requestContext } from '../common/request-context.js';
import { redactLogMessage } from '../common/pino-logger.js';

const POLL_INTERVAL_MS = 750;
const BASE_RETRY_DELAY_MS = 2_000;
const MAX_RETRY_DELAY_MS = 30_000;

@Injectable()
export class AssistantTaskProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AssistantTaskProcessor.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;
  private lastQueuePollErrorAt = 0;

  constructor(
    private readonly assistantTasks: AssistantTaskRepository,
    private readonly conversations: ConversationsRepository,
    private readonly assistant: AssistantOrchestrator,
    private readonly realtime: ConversationsGateway,
    @Optional() private readonly handoff?: HandoffService,
  ) {}

  onModuleInit() {
    void this.processNext();
    this.timer = setInterval(() => void this.processNext(), POLL_INTERVAL_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async processNext() {
    if (this.running) return;
    this.running = true;
    let task: Awaited<ReturnType<AssistantTaskRepository['claimNextAssistantTask']>> = null;

    try {
      task = await this.assistantTasks.claimNextAssistantTask();
      if (!task) return;
      const claimedTask = task;

      const processingStatus = await this.conversations.getAssistantTask(claimedTask.profileId, claimedTask.id);
      if (processingStatus) this.realtime.publishTask(claimedTask.conversationId, processingStatus);

      if (claimedTask.attempts > claimedTask.maxAttempts) {
        const failed = await this.assistantTasks.retryOrFailAssistantTask(claimedTask, 0);
        if (failed) {
          if (failed.message) this.realtime.publishMessage(claimedTask.conversationId, failed.message);
          this.realtime.publishTask(claimedTask.conversationId, failed.task);
          if (failed.task.status === 'FAILED') {
            await this.createProviderFailureHandoff(claimedTask);
          }
        }
        return;
      }

      const history = await this.conversations.getAssistantHistory(
        claimedTask.conversationId,
        claimedTask.messageId,
      );
      const respond = () => this.assistant.respond(
        {
          profileId: claimedTask.profileId,
          conversationId: claimedTask.conversationId,
          assistantTaskId: claimedTask.id,
        },
        history,
      );
      const reply = claimedTask.requestId
        ? await requestContext.run(claimedTask.requestId, respond)
        : await respond();
      const completed = await this.assistantTasks.completeAssistantTask(claimedTask, reply);
      if (completed) {
        // Keep the typing bubble visible until the assistant reply is delivered.
        this.realtime.publishMessage(claimedTask.conversationId, completed.message);
        this.realtime.publishTask(claimedTask.conversationId, completed.task);
      } else {
        // A handoff transaction may complete the task before this worker can
        // commit its reply. Publish the persisted notice when available, then
        // always publish the authoritative task state so the client can stop
        // its typing indicator even when a notice was deduplicated.
        if (reply.handoffNotice) {
          this.realtime.publishMessage(claimedTask.conversationId, reply.handoffNotice);
        }
        const currentTask = await this.conversations.getAssistantTask(
          claimedTask.profileId,
          claimedTask.id,
        );
        if (currentTask) {
          this.realtime.publishTask(claimedTask.conversationId, currentTask);
        }
      }
    } catch (error) {
      if (!task) {
        const now = Date.now();
        if (now - this.lastQueuePollErrorAt >= 30_000) {
          this.logger.error('Failed to poll the assistant task queue');
          this.lastQueuePollErrorAt = now;
        }
      }
      if (task) {
        const delay = Math.min(
          MAX_RETRY_DELAY_MS,
          BASE_RETRY_DELAY_MS * 2 ** Math.max(0, task.attempts - 1),
        );
        try {
          const failed = await this.assistantTasks.retryOrFailAssistantTask(task, delay);
          if (failed) {
            // Deliver the final assistant bubble before hiding the typing indicator.
            if (failed.message) this.realtime.publishMessage(task.conversationId, failed.message);
            this.realtime.publishTask(task.conversationId, failed.task);
            if (failed.task.status === 'FAILED') {
              await this.createProviderFailureHandoff(task);
            }
          }
        } catch {
          this.logger.error('Failed to update assistant task after provider error');
        }
        const errorType =
          error instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,60}$/.test(error.name)
            ? error.name
            : 'UnknownError';
        const rawErrorMessage =
          error instanceof Error ? error.message : String(error);
        const errorMessage = redactLogMessage(rawErrorMessage).slice(0, 500);
        this.logger.warn(
          JSON.stringify({
            event: 'assistant_task_failed',
            attempt: task.attempts,
            maxAttempts: task.maxAttempts,
            errorType,
            errorMessage,
          }),
        );
      }
    } finally {
      this.running = false;
    }
  }

  private async createProviderFailureHandoff(task: NonNullable<Awaited<ReturnType<AssistantTaskRepository['claimNextAssistantTask']>>>) {
    if (!this.handoff) return;
    try {
      const requestHandoff = () => this.handoff!.requestFromSystem({
        profileId: task.profileId,
        conversationId: task.conversationId,
        summary: 'Ассистент временно недоступен',
        facts: [
          'Ассистент не смог подготовить ответ после повторных попыток.',
          'Сообщение клиента сохранено в диалоге.',
        ],
        openQuestion: 'Проверить доступность ассистента и ответить клиенту.',
        priority: 'URGENT',
      });
      const result = task.requestId
        ? await requestContext.run(task.requestId, requestHandoff)
        : await requestHandoff();
      if (result.message) {
        this.realtime.publishMessage(task.conversationId, result.message);
      }
    } catch {
      this.logger.error('Failed to create a manager ticket after assistant failure');
    }
  }
}
