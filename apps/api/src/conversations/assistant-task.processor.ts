import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { AssistantOrchestrator } from '../assistant/assistant-orchestrator.js';
import { ConversationsRepository } from './conversations.repository.js';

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
    private readonly conversations: ConversationsRepository,
    private readonly assistant: AssistantOrchestrator,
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
    let task: Awaited<ReturnType<ConversationsRepository['claimNextAssistantTask']>> = null;

    try {
      task = await this.conversations.claimNextAssistantTask();
      if (!task) return;

      if (task.attempts > task.maxAttempts) {
        await this.conversations.retryOrFailAssistantTask(task, 0);
        return;
      }

      const history = await this.conversations.getAssistantHistory(
        task.conversationId,
        task.messageId,
      );
      const reply = await this.assistant.respond(
        {
          profileId: task.profileId,
          conversationId: task.conversationId,
          assistantTaskId: task.id,
        },
        history,
      );
      await this.conversations.completeAssistantTask(task, reply);
    } catch {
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
          await this.conversations.retryOrFailAssistantTask(task, delay);
        } catch {
          this.logger.error('Failed to update assistant task after provider error');
        }
        this.logger.warn(
          `Assistant task ${task.id} failed on attempt ${task.attempts}`,
        );
      }
    } finally {
      this.running = false;
    }
  }
}
