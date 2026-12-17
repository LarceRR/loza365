import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import { LLM_PROVIDER } from './assistant.types.js';
import type {
  AssistantConfirmationCard,
  AssistantQuestionnaire,
  AssistantSource,
  AssistantToolContext,
  AssistantQuestionnaireAnswer,
  ChatMessage,
  LlmProvider,
} from './assistant.types.js';
import { ToolRegistry } from './tool-registry.js';
import { buildSystemPrompt } from './prompts/system.prompt.js';

const logger = new Logger('AssistantOrchestrator');
const MAX_ITERATIONS = 5;
const MAX_HISTORY = 20;

type AssistantResponse = {
  text: string;
  sources: AssistantSource[];
  confirmationCard?: AssistantConfirmationCard;
  questionnaire?: AssistantQuestionnaire;
  actionLink?: { label: string; url: string };
  handoffNotice?: unknown;
};

@Injectable()
export class AssistantOrchestrator {
  constructor(
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    private readonly tools: ToolRegistry,
    @Inject(APP_ENV) private readonly environment: AppEnvironment,
  ) {}

  async respond(
    context: AssistantToolContext,
    history: {
      role: 'USER' | 'ASSISTANT' | 'MANAGER';
      text: string;
      questionnaireAnswer?: AssistantQuestionnaireAnswer;
    }[],
  ): Promise<AssistantResponse> {
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: buildSystemPrompt(this.environment.FIXED_NOW),
      },
      ...history.slice(-MAX_HISTORY).map((message): ChatMessage => ({
        role: message.role === 'USER' ? 'user' : 'assistant',
        content: message.questionnaireAnswer
          ? formatQuestionnaireAnswer(message.questionnaireAnswer)
          : message.role === 'ASSISTANT'
            ? localizeLegacyAssistantLabels(redactSensitiveText(message.text))
            : redactSensitiveText(message.text),
      })),
    ];
    const sources = new Map<string, AssistantSource>();
    let confirmationCard: AssistantConfirmationCard | undefined;
    let questionnaire: AssistantQuestionnaire | undefined;
    let actionLink: { label: string; url: string } | undefined;
    let handoffMessage: string | undefined;
    let handoffNotice: unknown;

    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration += 1) {
      const response = await this.llm.chat({
        messages,
        tools: this.tools.definitions(),
      });

      if (response.toolCalls.length === 0) {
        const text = response.content
          ? localizeLegacyAssistantLabels(response.content.trim()).slice(0, 4_000)
          : undefined;
        return {
          text:
            text ||
            (confirmationCard
              ? 'Проверьте карточку изменения ниже. Данные не изменятся, пока вы не подтвердите запрос.'
              : 'Не удалось подготовить ответ. Попробуйте переформулировать вопрос.'),
          sources: [...sources.values()],
          ...(confirmationCard ? { confirmationCard } : {}),
          ...(questionnaire ? { questionnaire } : {}),
          ...(actionLink ? { actionLink } : {}),
        };
      }

      const toolCalls = response.toolCalls.slice(0, 5);
      messages.push({
        role: 'assistant',
        content: response.content ?? '',
        toolCalls,
      });
      for (const call of toolCalls) {
        logToolCall(call.id, call.name);
        const proposalTool = call.name.startsWith('propose_');
        if (proposalTool && confirmationCard) {
          logToolResult(call.id, call.name, { error: 'ONLY_ONE_CHANGE_PER_TURN' });
          messages.push({
            role: 'tool',
            toolCallId: call.id,
            content: JSON.stringify({ error: 'ONLY_ONE_CHANGE_PER_TURN' }),
          });
          continue;
        }
        const result = await this.tools.execute(
          context,
          call.name,
          call.arguments,
        );
        logToolResult(call.id, call.name, result.data);
        if (proposalTool) {
          confirmationCard = readConfirmationCard(result.data) ?? confirmationCard;
        }
        if (call.name === 'start_login_email_change') {
          actionLink = readEmailChangeLink(result.data) ?? actionLink;
        }
        if (call.name === 'questionnaire') {
          questionnaire = readQuestionnaire(result.data) ?? questionnaire;
        }
        if (call.name === 'create_handoff' && isRecord(result.data)) {
          handoffMessage = result.data.created === true
            ? `Обращение передано менеджеру${typeof result.data.ticketNumber === 'number' ? ` №${result.data.ticketNumber}` : ''}.`
            : 'Не удалось передать обращение менеджеру сейчас.';
          handoffNotice = result.data.created === true
            ? readHandoffNotice(result.data.message)
            : undefined;
        }
        if (
          call.name === 'get_photo_diagnostics' &&
          isRecord(result.data) &&
          isRecord(result.data.managerReview) &&
          result.data.managerReview.created === true
        ) {
          handoffMessage =
            'Данные о фотографиях требуют проверки. Обращение передано менеджеру' +
            (typeof result.data.managerReview.ticketNumber === 'number'
              ? ` №${result.data.managerReview.ticketNumber}`
              : '') +
            '.';
          handoffNotice = readHandoffNotice(result.data.managerReview.message);
        }
        for (const source of result.sources?.slice(0, 20) ?? []) {
          if (sources.size >= 20) break;
          sources.set(source.type + ':' + source.ref, source);
        }
        messages.push({
          role: 'tool',
          toolCallId: call.id,
          content: JSON.stringify(result.data),
        });
        if (handoffMessage) break;
      }

      if (handoffMessage) {
        return {
          text: handoffMessage,
          sources: [...sources.values()],
          ...(handoffNotice ? { handoffNotice } : {}),
        };
      }

      // The card is already a complete user-facing result. Avoid another provider
      // round trip that could time out after the questionnaire was successfully made.
      if (questionnaire) {
        return {
          text: response.content
            ? localizeLegacyAssistantLabels(response.content.trim()).slice(0, 4_000)
            : 'Выберите подходящий вариант в карточке.',
          sources: [...sources.values()],
          questionnaire,
          ...(confirmationCard ? { confirmationCard } : {}),
          ...(actionLink ? { actionLink } : {}),
        };
      }
      if (confirmationCard) {
        return {
          text: 'Проверьте карточку изменения ниже. Данные не изменятся, пока вы не подтвердите запрос.',
          sources: [...sources.values()],
          confirmationCard,
          ...(actionLink ? { actionLink } : {}),
        };
      }
      if (actionLink) {
        return {
          text: 'Чтобы продолжить смену почты, откройте защищённую форму по ссылке ниже.',
          sources: [...sources.values()],
          actionLink,
        };
      }
      if (handoffMessage) {
        return {
          text: handoffMessage,
          sources: [...sources.values()],
          ...(handoffNotice ? { handoffNotice } : {}),
        };
      }
    }

    logger.warn('Assistant reached its tool iteration limit');
    return {
      text: confirmationCard
        ? 'Проверьте карточку изменения ниже. Данные не изменятся, пока вы не подтвердите запрос.'
        : 'Не удалось подготовить ответ. Попробуйте переформулировать вопрос.',
      sources: [...sources.values()],
      ...(confirmationCard ? { confirmationCard } : {}),
      ...(questionnaire ? { questionnaire } : {}),
      ...(actionLink ? { actionLink } : {}),
    };
  }

}

function localizeLegacyAssistantLabels(text: string): string {
  return text
    .replace(/\bBUYER\b/gi, 'покупатель')
    .replace(/\bOWNER\b/gi, 'владелец');
}

function formatQuestionnaireAnswer(answer: AssistantQuestionnaireAnswer): string {
  const selected = answer.selections
    .map((selection) => `[${selection.id}] ${selection.label}`)
    .join('; ');
  return redactSensitiveText(
    `Структурированный ответ на questionnaire ${answer.questionnaireId}. Вопрос ассистента: ${answer.question}. Пользователь выбрал: ${selected}. Считай этот выбор уже подтверждённым ответом и продолжай сценарий без повторного уточнения.`,
  );
}

function readEmailChangeLink(value: unknown): { label: string; url: string } | null {
  if (
    !isRecord(value) ||
    typeof value.url !== 'string' ||
    !/^\/account\/email-change\?req=[0-9a-f-]{36}$/i.test(value.url)
  ) return null;
  return { label: 'Открыть защищённую форму смены почты', url: value.url };
}

function readQuestionnaire(value: unknown): AssistantQuestionnaire | undefined {
  if (!isRecord(value) || value.status !== 'ready' || !isRecord(value.questionnaire)) {
    return undefined;
  }
  const candidate = value.questionnaire;
  if (
    typeof candidate.id !== 'string' ||
    typeof candidate.question !== 'string' ||
    (candidate.selectionMode !== 'single' && candidate.selectionMode !== 'multiple') ||
    !Array.isArray(candidate.options) ||
    candidate.options.length < 2 ||
    candidate.options.length > 8
  ) return undefined;

  const options = candidate.options.filter((option): option is Record<string, unknown> =>
    isRecord(option) &&
    typeof option.id === 'string' &&
    typeof option.label === 'string' &&
    typeof option.description === 'string' &&
    option.description.trim().length >= 5
  );
  if (options.length !== candidate.options.length) return undefined;
  return {
    id: candidate.id,
    question: candidate.question,
    selectionMode: candidate.selectionMode,
    options: options.map((option) => ({
      id: option.id as string,
      label: option.label as string,
      description: option.description as string,
    })),
    ...(typeof candidate.submitLabel === 'string' ? { submitLabel: candidate.submitLabel } : {}),
  };
}

function readConfirmationCard(value: unknown): AssistantConfirmationCard | null {
  if (!isRecord(value) || value.status !== 'confirmation_required') return null;
  if (
    typeof value.actionId !== 'string' ||
    typeof value.expiresAt !== 'string' ||
    !isRecord(value.diff) ||
    typeof value.diff.label !== 'string' ||
    (value.diff.oldValue !== null && typeof value.diff.oldValue !== 'string') ||
    typeof value.diff.newValue !== 'string' ||
    typeof value.diff.pdfReissue !== 'boolean'
  ) {
    return null;
  }
  return {
    actionId: value.actionId,
    status: 'PENDING',
    label: value.diff.label,
    oldValue: value.diff.oldValue,
    newValue: value.diff.newValue,
    pdfReissue: value.diff.pdfReissue,
    expiresAt: value.expiresAt,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readHandoffNotice(value: unknown): Record<string, unknown> | undefined {
  if (
    !isRecord(value) ||
    value.role !== 'SYSTEM' ||
    typeof value.id !== 'string' ||
    typeof value.sequence !== 'string' ||
    typeof value.text !== 'string'
  ) {
    return undefined;
  }
  return value;
}

function logToolCall(toolCallId: string, toolName: string) {
  logger.log(JSON.stringify({
    event: 'assistant_tool_call',
    toolCallId,
    toolName,
  }));
}

function logToolResult(toolCallId: string, toolName: string, data: unknown) {
  const error = isRecord(data) && typeof data.error === 'string' ? data.error : undefined;
  logger.log(JSON.stringify({
    event: 'assistant_tool_result',
    toolCallId,
    toolName,
    outcome: error ? 'failure' : 'success',
  }));
}

export function redactSensitiveText(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[скрытый адрес]')
    .replace(/\+?\d(?:[\s().-]*\d){9,14}/g, '[скрытый телефон]')
    .replace(
      /(^|[^\p{L}\p{N}_])(пароль|password|token|токен|код подтверждения)(?:\s+(?:is|это))?\s*[:=]?\s*\S+/giu,
      (_match, prefix: string, label: string) => prefix + label + ' [скрыто]',
    )
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[скрытый токен]')
    .slice(0, 2_000);
}
