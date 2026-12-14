import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { APP_ENV } from '../../config/env.js';
import type { AppEnvironment } from '../../config/env.js';
import type { ChatMessage, LlmProvider } from '../assistant.types.js';

const REQUEST_TIMEOUT_MS = 30_000;

@Injectable()
export class OpenRouterProvider implements LlmProvider {
  constructor(@Inject(APP_ENV) private readonly environment: AppEnvironment) {}

  async chat(input: {
    messages: ChatMessage[];
    tools: {
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    }[];
  }) {
    if (this.environment.NODE_ENV === 'production') {
      throw new ServiceUnavailableException(
        'OpenRouter is disabled in production until an approved provider is configured',
      );
    }
    if (!this.environment.OPENROUTER_API_KEY) {
      throw new ServiceUnavailableException(
        'The assistant model is not configured',
      );
    }

    let response: Response | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        response = await fetch(
          'https://openrouter.ai/api/v1/chat/completions',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${this.environment.OPENROUTER_API_KEY}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: this.environment.OPENROUTER_MODEL,
              messages: input.messages.map(toOpenRouterMessage),
              tools: input.tools.map((tool) => ({
                type: 'function',
                function: {
                  name: tool.name,
                  description: tool.description,
                  parameters: tool.parameters,
                },
              })),
              tool_choice: 'auto',
            }),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          },
        );
        break;
      } catch (error) {
        if (attempt === 1 || !isTransientNetworkError(error)) {
          throw new ServiceUnavailableException(
            'The assistant model is temporarily unavailable',
          );
        }
      }
    }

    if (!response?.ok) {
      throw new ServiceUnavailableException(
        'The assistant model is temporarily unavailable',
      );
    }

    const payload: unknown = await response.json().catch(() => null);
    const choice = readFirstChoice(payload);
    if (!choice) {
      throw new ServiceUnavailableException(
        'The assistant model returned an invalid response',
      );
    }

    return choice;
  }
}

function toOpenRouterMessage(message: ChatMessage) {
  if (message.role === 'assistant' && message.toolCalls?.length) {
    return {
      role: 'assistant',
      content: message.content || null,
      tool_calls: message.toolCalls.map((toolCall) => ({
        id: toolCall.id,
        type: 'function',
        function: {
          name: toolCall.name,
          arguments: toolCall.arguments,
        },
      })),
    };
  }
  if (message.role === 'tool') {
    return {
      role: 'tool',
      tool_call_id: message.toolCallId,
      content: message.content,
    };
  }
  return { role: message.role, content: message.content };
}

function readFirstChoice(value: unknown): {
  content: string | null;
  toolCalls: NonNullable<ChatMessage['toolCalls']>;
} | null {
  if (!isRecord(value) || !Array.isArray(value.choices)) return null;
  const first = value.choices[0];
  if (!isRecord(first) || !isRecord(first.message)) return null;
  const message = first.message;
  const toolCalls = Array.isArray(message.tool_calls)
    ? message.tool_calls.flatMap((call) => {
        if (
          !isRecord(call) ||
          typeof call.id !== 'string' ||
          !isRecord(call.function) ||
          typeof call.function.name !== 'string' ||
          typeof call.function.arguments !== 'string'
        ) {
          return [];
        }
        return [
          {
            id: call.id,
            name: call.function.name,
            arguments: call.function.arguments,
          },
        ];
      })
    : [];
  return {
    content: typeof message.content === 'string' ? message.content : null,
    toolCalls,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isTransientNetworkError(error: unknown): boolean {
  return error instanceof TypeError || error instanceof DOMException;
}
