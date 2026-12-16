import { ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  AssistantQuestionnaire,
  AssistantQuestionnaireAnswer,
} from '../assistant/assistant.types.js';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';

type ClaimedAssistantTask = {
  id: string;
  conversationId: string;
  messageId: string;
  profileId: string;
  attempts: number;
  maxAttempts: number;
  lockToken: string;
  requestId?: string | null;
};

type AssistantReply = {
  text: string;
  sources: unknown[];
  confirmationCard?: unknown;
  questionnaire?: AssistantQuestionnaire;
  actionLink?: { label: string; url: string };
};

const taskStatusSelect = {
  id: true,
  status: true,
  attempts: true,
  maxAttempts: true,
  availableAt: true,
  lastErrorCode: true,
} as const;

const messageSelect = {
  id: true,
  sequence: true,
  role: true,
  text: true,
  sentAt: true,
  meta: true,
  assistantTask: { select: taskStatusSelect },
} as const;

@Injectable()
export class ConversationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findActiveConversationIdForProfile(profileId: string) {
    return this.prisma.conversation.findFirst({
      where: { profileId, status: { not: 'CLOSED' } },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
  }

  async findOrCreateActiveForProfile(profileId: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT "id" FROM "profiles" WHERE "id" = $1::varchar(40) FOR UPDATE',
        profileId,
      );
      const conversation = await tx.conversation.findFirst({
        where: { profileId, status: { not: 'CLOSED' } },
        orderBy: { id: 'asc' },
        include: {
          messages: {
            orderBy: { sequence: 'asc' },
            take: 100,
            select: messageSelect,
          },
        },
      });
      const activeConversation = conversation ?? await tx.conversation.create({
        data: { id: randomUUID(), profileId, status: 'AI_ACTIVE' },
        include: {
          messages: {
            orderBy: { sequence: 'asc' },
            take: 100,
            select: messageSelect,
          },
        },
      });
      return {
        ...activeConversation,
        messages: activeConversation.messages.map(serializeMessage),
      };
    });
  }

  async createWelcomeMessage(conversationId: string, text: string, questionnaire: AssistantQuestionnaire) {
    await this.prisma.message.createMany({
      data: [{
        id: conversationId,
        conversationId,
        role: 'ASSISTANT',
        text,
        sentAt: new Date(),
        meta: toPrismaJson({ questionnaire, proactive: true }),
      }],
      skipDuplicates: true,
    });
    const message = await this.prisma.message.findUniqueOrThrow({
      where: { id: conversationId },
      select: messageSelect,
    });
    return serializeMessage(message);
  }

  async enqueueUserMessage(input: {
    conversationId: string;
    senderId: string;
    text: string;
    clientMessageId: string;
    requestId?: string;
    questionnaireAnswer?: AssistantQuestionnaireAnswer;
  }) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const message = await tx.message.create({
          data: {
            id: randomUUID(),
            conversationId: input.conversationId,
            senderId: input.senderId,
            role: 'USER',
            text: input.text,
            clientMessageId: input.clientMessageId,
            sentAt: new Date(),
            ...(input.questionnaireAnswer
              ? { meta: toPrismaJson({ questionnaireAnswer: input.questionnaireAnswer }) }
              : {}),
          },
          select: {
            id: true,
            sequence: true,
            role: true,
            text: true,
            sentAt: true,
            meta: true,
          },
        });

        // Lock the current conversation mode inside this transaction. Never
        // trust a status cached by the browser or a previous service read.
        const aiActive = await tx.conversation.updateMany({
          where: { id: input.conversationId, status: 'AI_ACTIVE' },
          data: { status: 'AI_ACTIVE' },
        });
        const shouldQueueAssistant = aiActive.count === 1;

        if (!shouldQueueAssistant) {
          const waiting = await tx.conversation.updateMany({
            where: {
              id: input.conversationId,
              status: 'WAITING_FOR_MANAGER',
            },
            data: { status: 'WAITING_FOR_MANAGER' },
          });
          if (waiting.count !== 1) {
            const managerActive = await tx.conversation.updateMany({
              where: {
                id: input.conversationId,
                status: 'MANAGER_ACTIVE',
              },
              data: { status: 'MANAGER_ACTIVE' },
            });
            if (managerActive.count !== 1) {
              throw new ConflictException('Conversation is no longer active');
            }
          }
        }

        const task = shouldQueueAssistant
          ? await tx.assistantTask.create({
              data: {
                conversationId: input.conversationId,
                messageId: message.id,
                ...(input.requestId ? { requestId: input.requestId } : {}),
              },
              select: taskStatusSelect,
            })
          : null;

        return {
          message: serializeMessage({ ...message, assistantTask: task }),
          task,
          duplicate: false,
        };
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;

      const existing = await this.prisma.message.findUnique({
        where: { clientMessageId: input.clientMessageId },
        select: {
          id: true,
          sequence: true,
          conversationId: true,
          senderId: true,
          role: true,
          text: true,
          sentAt: true,
          meta: true,
          assistantTask: { select: taskStatusSelect },
        },
      });

      if (
        !existing ||
        existing.conversationId !== input.conversationId ||
        existing.senderId !== input.senderId ||
        existing.text !== input.text
      ) {
        throw new ConflictException('Idempotency key already belongs to another message');
      }

      const message = serializeMessage({
        id: existing.id,
        sequence: existing.sequence,
        role: existing.role,
        text: existing.text,
        sentAt: existing.sentAt,
        meta: existing.meta,
        assistantTask: existing.assistantTask,
      });
      return {
        message,
        task: existing.assistantTask,
        duplicate: true,
      };
    }
  }

  async findMessagesAfter(
    conversationId: string,
    cursor?: { id: string; sequence: bigint },
  ) {
    const messages = await this.prisma.message.findMany({
      where: {
        conversationId,
        ...(cursor ? { sequence: { gt: cursor.sequence } } : {}),
      },
      orderBy: { sequence: 'asc' },
      take: 100,
      select: messageSelect,
    });
    return messages.map(serializeMessage);
  }

  findMessage(conversationId: string, messageId: string) {
    return this.prisma.message.findFirst({
      where: { id: messageId, conversationId },
      select: { id: true, sequence: true },
    });
  }

  getAssistantTask(profileId: string, taskId: string) {
    return this.prisma.assistantTask.findFirst({
      where: { id: taskId, conversation: { profileId } },
      select: taskStatusSelect,
    });
  }

  getAssistantTasks(profileId: string, taskIds: string[]) {
    return this.prisma.assistantTask.findMany({
      where: {
        id: { in: taskIds },
        conversation: { profileId },
      },
      select: taskStatusSelect,
    });
  }

  async getAssistantHistory(conversationId: string, throughMessageId: string) {
    const currentMessage = await this.prisma.message.findFirst({
      where: { id: throughMessageId, conversationId },
      select: { sequence: true },
    });
    if (!currentMessage) throw new ConflictException('Queued message no longer exists');

    const messages = await this.prisma.message.findMany({
      where: {
        conversationId,
        sequence: { lte: currentMessage.sequence },
      },
      orderBy: { sequence: 'desc' },
      take: 100,
      select: { role: true, text: true, meta: true },
    });

    return messages.reverse().map((message): {
      role: 'USER' | 'MANAGER' | 'ASSISTANT';
      text: string;
      questionnaireAnswer?: AssistantQuestionnaireAnswer;
    } => {
      const role = message.role === 'USER'
        ? 'USER'
        : message.role === 'MANAGER'
          ? 'MANAGER'
          : 'ASSISTANT';
      const questionnaireAnswer = readQuestionnaireAnswer(message.meta);
      const questionnaire = readStoredQuestionnaire(message.meta);
      const text = role === 'ASSISTANT' && questionnaire
        ? `${message.text}\n[Карточка вариантов, показанная клиенту]\nВопрос: ${questionnaire.question}\nВарианты: ${questionnaire.options.map((option) => option.label).join('; ')}`
        : message.text;
      return {
        role,
        text,
        ...(questionnaireAnswer ? { questionnaireAnswer } : {}),
      };
    });
  }

  async claimNextAssistantTask(): Promise<ClaimedAssistantTask | null> {
    const lockToken = randomUUID();
    const query = [
      'WITH candidate AS (',
      '  SELECT task."id"',
      '  FROM "assistant_tasks" AS task',
      '  INNER JOIN "messages" AS source_message ON source_message."id" = task."message_id"',
      '  WHERE (',
      '    (task."status" IN (\'QUEUED\'::"AssistantTaskStatus", \'RETRYING\'::"AssistantTaskStatus")',
      '      AND task."available_at" <= CURRENT_TIMESTAMP)',
      '    OR (task."status" = \'PROCESSING\'::"AssistantTaskStatus"',
      '      AND task."locked_at" < CURRENT_TIMESTAMP - INTERVAL \'5 minutes\')',
      '  )',
      '  AND EXISTS (',
      '    SELECT 1 FROM "conversations" AS active_conversation',
      '    WHERE active_conversation."id" = task."conversation_id"',
      '      AND active_conversation."status" = \'AI_ACTIVE\'::"ConversationStatus"',
      '  )',
      '  AND NOT EXISTS (',
      '    SELECT 1 FROM "assistant_tasks" AS active',
      '    WHERE active."conversation_id" = task."conversation_id"',
      '      AND active."status" = \'PROCESSING\'::"AssistantTaskStatus"',
      '      AND active."id" <> task."id"',
      '  )',
      '  AND NOT EXISTS (',
      '    SELECT 1',
      '    FROM "assistant_tasks" AS earlier',
      '    INNER JOIN "messages" AS earlier_message ON earlier_message."id" = earlier."message_id"',
      '    WHERE earlier."conversation_id" = task."conversation_id"',
      '      AND earlier."status" IN (\'QUEUED\'::"AssistantTaskStatus", \'PROCESSING\'::"AssistantTaskStatus", \'RETRYING\'::"AssistantTaskStatus")',
      '      AND earlier_message."sequence" < source_message."sequence"',
      '  )',
      '  ORDER BY source_message."sequence" ASC',
      '  LIMIT 1',
      '  FOR UPDATE OF task SKIP LOCKED',
      ')',
      'UPDATE "assistant_tasks" AS task',
      'SET "status" = \'PROCESSING\'::"AssistantTaskStatus",',
      '    "attempts" = task."attempts" + 1,',
      '    "locked_at" = CURRENT_TIMESTAMP,',
      '    "lock_token" = $1::uuid,',
      '    "updated_at" = CURRENT_TIMESTAMP',
      'FROM candidate',
      'WHERE task."id" = candidate."id"',
      'RETURNING task."id", task."conversation_id" AS "conversationId",',
      '  task."message_id" AS "messageId", task."attempts",',
      '  task."max_attempts" AS "maxAttempts", task."lock_token" AS "lockToken",',
      '  task."request_id" AS "requestId",',
      '  (SELECT c."profile_id" FROM "conversations" c WHERE c."id" = task."conversation_id") AS "profileId"',
    ].join('\n');

    try {
      const tasks = await this.prisma.$queryRawUnsafe<ClaimedAssistantTask[]>(query, lockToken);
      return tasks[0] ?? null;
    } catch (error) {
      if (isUniqueConstraintError(error)) return null;
      throw error;
    }
  }

  async completeAssistantTask(task: ClaimedAssistantTask, reply: AssistantReply) {
    return this.prisma.$transaction(async (tx) => {
      const activeConversation = await tx.conversation.updateMany({
        where: { id: task.conversationId, status: 'AI_ACTIVE' },
        data: { status: 'AI_ACTIVE' },
      });
      if (activeConversation.count !== 1) {
        await tx.assistantTask.updateMany({
          where: { id: task.id, status: 'PROCESSING', lockToken: task.lockToken },
          data: { status: 'COMPLETED', lockedAt: null, lockToken: null, lastErrorCode: null },
        });
        return null;
      }

      const updated = await tx.assistantTask.updateMany({
        where: {
          id: task.id,
          status: 'PROCESSING',
          lockToken: task.lockToken,
        },
        data: {
          status: 'COMPLETED',
          lockedAt: null,
          lockToken: null,
          lastErrorCode: null,
        },
      });
      if (updated.count !== 1) return null;

      const completedTask = await tx.assistantTask.findUnique({
        where: { id: task.id },
        select: taskStatusSelect,
      });
      if (!completedTask) return null;

      const message = await tx.message.create({
        data: {
          id: randomUUID(),
          conversationId: task.conversationId,
          role: 'ASSISTANT',
          text: reply.text,
          sentAt: new Date(),
          meta: toPrismaJson({
            sources: reply.sources,
            ...(reply.confirmationCard
              ? { confirmationCard: reply.confirmationCard }
              : {}),
            ...(reply.questionnaire ? { questionnaire: reply.questionnaire } : {}),
            ...(reply.actionLink ? { actionLink: reply.actionLink } : {}),
          }),
        },
        select: messageSelect,
      });
      return {
        task: completedTask,
        message: serializeMessage(message),
      };
    });
  }

  async retryOrFailAssistantTask(task: ClaimedAssistantTask, delayMs: number) {
    return this.prisma.$transaction(async (tx) => {
      const activeConversation = await tx.conversation.updateMany({
        where: { id: task.conversationId, status: 'AI_ACTIVE' },
        data: { status: 'AI_ACTIVE' },
      });
      if (activeConversation.count !== 1) {
        const handedOff = await tx.assistantTask.updateMany({
          where: {
            id: task.id,
            status: 'PROCESSING',
            lockToken: task.lockToken,
          },
          data: {
            status: 'COMPLETED',
            lockedAt: null,
            lockToken: null,
            lastErrorCode: null,
          },
        });
        if (handedOff.count !== 1) return null;
        const completedTask = await tx.assistantTask.findUnique({
          where: { id: task.id },
          select: taskStatusSelect,
        });
        return completedTask ? { task: completedTask, message: null } : null;
      }

      const retry = task.attempts < task.maxAttempts;
      const updated = await tx.assistantTask.updateMany({
        where: {
          id: task.id,
          status: 'PROCESSING',
          lockToken: task.lockToken,
        },
        data: {
          status: retry ? 'RETRYING' : 'FAILED',
          availableAt: new Date(Date.now() + delayMs),
          lockedAt: null,
          lockToken: null,
          lastErrorCode: 'ASSISTANT_UNAVAILABLE',
        },
      });
      if (updated.count !== 1) return null;

      const updatedTask = await tx.assistantTask.findUnique({
        where: { id: task.id },
        select: taskStatusSelect,
      });
      if (!updatedTask) return null;

      let systemMessage: unknown = null;
      if (!retry) {
        await tx.pendingAction.updateMany({
          where: {
            sourceTaskId: task.id,
            status: 'PENDING',
          },
          data: { status: 'FAILED' },
        });

        const failedMessage = await tx.message.create({
          data: {
            id: randomUUID(),
            conversationId: task.conversationId,
            role: 'ASSISTANT',
            text: 'Не удалось получить ответ. Ваше сообщение сохранено. Попробуйте ещё раз позже или обратитесь к менеджеру.',
            sentAt: new Date(),
            meta: { taskId: task.id, deliveryStatus: 'FAILED' },
          },
          select: messageSelect,
        });
        systemMessage = serializeMessage(failedMessage);
      }
      return { task: updatedTask, message: systemMessage };
    });
  }
}


function toPrismaJson(value: object): Prisma.InputJsonValue {
  // Prisma's recursive JSON input type requires a string index signature,
  // which application interfaces such as AssistantQuestionnaire do not have.
  // Round-tripping through JSON validates and normalizes the persisted value.
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function serializeMessage<T extends { sequence: bigint }>(message: T) {
  return { ...message, sequence: message.sequence.toString() };
}

function isUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }

  const value = error as {
    code?: string;
    meta?: { code?: string };
  };
  return (
    value.code === 'P2002' ||
    value.code === '23505' ||
    (value.code === 'P2010' && value.meta?.code === '23505')
  );
}


function readQuestionnaireAnswer(value: unknown): AssistantQuestionnaireAnswer | undefined {
  if (!isRecord(value) || !isRecord(value.questionnaireAnswer)) return undefined;
  const answer = value.questionnaireAnswer;
  if (
    typeof answer.questionnaireId !== 'string' ||
    typeof answer.question !== 'string' ||
    !Array.isArray(answer.selections)
  ) return undefined;
  const selections = answer.selections.filter((selection): selection is { id: string; label: string } =>
    isRecord(selection) &&
    typeof selection.id === 'string' &&
    typeof selection.label === 'string',
  );
  if (selections.length !== answer.selections.length || selections.length === 0) return undefined;
  return {
    questionnaireId: answer.questionnaireId,
    question: answer.question,
    selections,
  };
}

function readStoredQuestionnaire(value: unknown): AssistantQuestionnaire | undefined {
  if (!isRecord(value) || !isRecord(value.questionnaire)) return undefined;
  const candidate = value.questionnaire;
  if (
    typeof candidate.id !== 'string' ||
    typeof candidate.question !== 'string' ||
    (candidate.selectionMode !== 'single' && candidate.selectionMode !== 'multiple') ||
    !Array.isArray(candidate.options)
  ) return undefined;
  const options = candidate.options.filter((option): option is { id: string; label: string; description: string } =>
    isRecord(option) &&
    typeof option.id === 'string' &&
    typeof option.label === 'string' &&
    typeof option.description === 'string',
  );
  if (options.length !== candidate.options.length || options.length < 2) return undefined;
  return {
    id: candidate.id,
    question: candidate.question,
    selectionMode: candidate.selectionMode,
    options,
    ...(typeof candidate.submitLabel === 'string' ? { submitLabel: candidate.submitLabel } : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
