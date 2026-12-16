import { ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  AssistantQuestionnaire,
  AssistantQuestionnaireAnswer,
} from '../assistant/assistant.types.js';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { serializeMessage } from '../common/message.serializer.js';
import { isUniqueConstraintError } from '../prisma/prisma-errors.js';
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
              select: assistantTaskStatusSelect,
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
          assistantTask: { select: assistantTaskStatusSelect },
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
      select: assistantTaskStatusSelect,
    });
  }

  getAssistantTasks(profileId: string, taskIds: string[]) {
    return this.prisma.assistantTask.findMany({
      where: {
        id: { in: taskIds },
        conversation: { profileId },
      },
      select: assistantTaskStatusSelect,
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


}


function toPrismaJson(value: object): Prisma.InputJsonValue {
  // Prisma's recursive JSON input type requires a string index signature,
  // which application interfaces such as AssistantQuestionnaire do not have.
  // Round-tripping through JSON validates and normalizes the persisted value.
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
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
