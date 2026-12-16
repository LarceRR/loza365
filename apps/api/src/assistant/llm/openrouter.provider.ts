import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { APP_ENV } from '../../config/env.js';
import type { AppEnvironment } from '../../config/env.js';
import { requestContext } from '../../common/request-context.js';
import type { ChatMessage, LlmProvider } from '../assistant.types.js';

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_NETWORK_ATTEMPTS = 2;
const logger = new Logger('OpenRouterProvider');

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
    const requestId = requestContext.getRequestId();

    if (this.environment.NODE_ENV === 'production') {
      logFailure('provider_disabled_in_production', {
        requestId,
        model: this.environment.OPENROUTER_MODEL,
      });
      throw new ServiceUnavailableException(
        'OpenRouter is disabled in production until an approved provider is configured',
      );
    }
    if (!this.environment.OPENROUTER_API_KEY) {
      logFailure('missing_api_key', {
        requestId,
        model: this.environment.OPENROUTER_MODEL,
        environment: this.environment.NODE_ENV,
      });
      throw new ServiceUnavailableException(
        'The assistant model is not configured',
      );
    }

    let response: Response | undefined;
    for (let attempt = 1; attempt <= MAX_NETWORK_ATTEMPTS; attempt += 1) {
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
        const networkDetails = describeNetworkError(error, this.environment.OPENROUTER_API_KEY);
        logFailure(isTimeoutError(error) ? 'request_timeout' : 'network_error', {
          requestId,
          model: this.environment.OPENROUTER_MODEL,
          attempt,
          maxAttempts: MAX_NETWORK_ATTEMPTS,
          ...networkDetails,
        });
        if (attempt === MAX_NETWORK_ATTEMPTS || !isTransientNetworkError(error)) {
          throw new ServiceUnavailableException(
            'The assistant model is temporarily unavailable',
          );
        }
      }
    }

    if (!response) {
      logFailure('empty_provider_response', {
        requestId,
        model: this.environment.OPENROUTER_MODEL,
      });
      throw new ServiceUnavailableException(
        'The assistant model is temporarily unavailable',
      );
    }

    if (!response.ok) {
      const providerError = await readHttpError(response);
      logFailure('http_error', {
        requestId,
        model: this.environment.OPENROUTER_MODEL,
        status: response.status,
        statusText: response.statusText,
        providerRequestId:
          response.headers.get('x-request-id') ??
          response.headers.get('x-openrouter-request-id') ??
          undefined,
        providerErrorCode: providerError.code,
        providerErrorMessage: sanitizeLogText(
          providerError.message,
          this.environment.OPENROUTER_API_KEY,
        ),
      });
      throw new ServiceUnavailableException(
        'The assistant model is temporarily unavailable',
      );
    }

    let responseText: string;
    try {
      responseText = await response.text();
    } catch (error) {
      logFailure(isTimeoutError(error) ? 'response_body_timeout' : 'response_body_error', {
        requestId,
        model: this.environment.OPENROUTER_MODEL,
        status: response.status,
        errorName: error instanceof Error ? error.name : 'UnknownError',
        errorMessage: sanitizeLogText(
          error instanceof Error ? error.message : String(error),
          this.environment.OPENROUTER_API_KEY,
        ),
      });
      throw new ServiceUnavailableException('The assistant model response could not be read');
    }

    let payload: unknown;
    try {
      payload = JSON.parse(responseText) as unknown;
    } catch (error) {
      logFailure('invalid_json_response', {
        requestId,
        model: this.environment.OPENROUTER_MODEL,
        status: response.status,
        errorName: error instanceof Error ? error.name : 'UnknownError',
        errorMessage: sanitizeLogText(
          error instanceof Error ? error.message : String(error),
          this.environment.OPENROUTER_API_KEY,
        ),
      });
      throw new ServiceUnavailableException('The assistant model returned invalid JSON');
    }

    const choice = readFirstChoice(payload);
    if (!choice) {
      const providerError = readProviderError(payload);
      logFailure('invalid_provider_response', {
        requestId,
        model: this.environment.OPENROUTER_MODEL,
        providerErrorCode: providerError.code,
        providerErrorMessage: sanitizeLogText(
          providerError.message,
          this.environment.OPENROUTER_API_KEY,
        ),
        responseKeys: isRecord(payload) ? Object.keys(payload).slice(0, 20) : [],
      });
      throw new ServiceUnavailableException(
        'The assistant model returned an invalid response',
      );
    }

    return choice;
  }
}

function logFailure(
  reason: string,
  details: Record<string, string | number | undefined | string[]>,
) {
  logger.error(
    JSON.stringify({
      event: 'assistant_provider_failure',
      provider: 'openrouter',
      reason,
      ...details,
    }),
  );
}

async function readHttpError(response: Response): Promise<{
  code?: string | number;
  message?: string;
}> {
  const body = await response.text().catch(() => '');
  if (!body) return {};
  try {
    return readProviderError(JSON.parse(body) as unknown);
  } catch {
    return { message: body.slice(0, 300) };
  }
}

function readProviderError(value: unknown): {
  code?: string | number;
  message?: string;
} {
  if (!isRecord(value) || !isRecord(value.error)) return {};
  const error = value.error;
  return {
    ...(typeof error.code === 'string' || typeof error.code === 'number'
      ? { code: error.code }
      : {}),
    ...(typeof error.message === 'string' ? { message: error.message } : {}),
  };
}

function sanitizeLogText(value: string | undefined, apiKey: string): string | undefined {
  if (!value) return undefined;
  let sanitized = value
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/sk-(?:or-v1-)?[A-Za-z0-9_-]{8,}/gi, '[REDACTED]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL]')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  if (apiKey) sanitized = sanitized.replaceAll(apiKey, '[REDACTED]');
  return sanitized.slice(0, 300);
}

function describeNetworkError(
  error: unknown,
  apiKey: string,
): Record<string, string | number | undefined> {
  const errorName = error instanceof Error ? error.name : 'UnknownError';
  const errorMessage = sanitizeLogText(
    error instanceof Error ? error.message : String(error),
    apiKey,
  );
  const cause =
    error instanceof Error && 'cause' in error ? error.cause : undefined;
  const causeRecord = isRecord(cause) ? cause : undefined;
  const causeCode =
    causeRecord && (typeof causeRecord.code === 'string' || typeof causeRecord.code === 'number')
      ? causeRecord.code
      : undefined;
  const causeMessage =
    cause instanceof Error
      ? sanitizeLogText(cause.message, apiKey)
      : causeRecord && typeof causeRecord.message === 'string'
        ? sanitizeLogText(causeRecord.message, apiKey)
        : undefined;

  return {
    errorName,
    errorMessage,
    ...(causeCode !== undefined ? { causeCode } : {}),
    ...(causeMessage ? { causeMessage } : {}),
  };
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

function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError';
}
