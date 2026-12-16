import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { isUniqueConstraintError } from '../prisma/prisma-errors.js';
import { serializeMessage } from '../common/message.serializer.js';
import { toPrismaJson } from '../common/prisma-json.js';
import type { AssistantReply, ClaimedAssistantTask } from './assistant-task.types.js';
import { assistantTaskStatusSelect } from './assistant-task.types.js';

const messageSelect = {
  id: true,
  sequence: true,
  role: true,
  text: true,
  sentAt: true,
  meta: true,
  assistantTask: { select: assistantTaskStatusSelect },
} as const;

@Injectable()
export class AssistantTaskRepository {
  constructor(private readonly prisma: PrismaService) {}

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
        select: assistantTaskStatusSelect,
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
          select: assistantTaskStatusSelect,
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
        select: assistantTaskStatusSelect,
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
