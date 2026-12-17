import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import Replicate from 'replicate';
import { APP_ENV } from '../../config/env.js';
import type { AppEnvironment } from '../../config/env.js';
import { requestContext } from '../../common/request-context.js';
import type { ChatMessage, LlmProvider } from '../assistant.types.js';

const REQUEST_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_TOKENS = 2_048;
const MAX_TOOL_CALLS = 5;

const TOKENS = {
  begin: '<｜begin▁of▁sentence｜>',
  user: '<｜User｜>',
  assistant: '<｜Assistant｜>',
  end: '<｜end▁of▁sentence｜>',
  toolCallsBegin: '<｜tool▁calls▁begin｜>',
  toolCallsEnd: '<｜tool▁calls▁end｜>',
  toolCallBegin: '<｜tool▁call▁begin｜>',
  toolCallEnd: '<｜tool▁call▁end｜>',
  toolSeparator: '<｜tool▁sep｜>',
  toolOutputBegin: '<｜tool▁output▁begin｜>',
  toolOutputEnd: '<｜tool▁output▁end｜>',
} as const;

const logger = new Logger('ReplicateProvider');
type ReplicateModelIdentifier = `${string}/${string}` | `${string}/${string}:${string}`;

type AssistantToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

type ParsedResponse = {
  content: string | null;
  toolCalls: NonNullable<ChatMessage['toolCalls']>;
};

class InvalidReplicateOutputError extends Error {}

@Injectable()
export class ReplicateProvider implements LlmProvider {
  private client?: Replicate;

  constructor(@Inject(APP_ENV) private readonly environment: AppEnvironment) {}

  async chat(input: {
    messages: ChatMessage[];
    tools: AssistantToolDefinition[];
  }): Promise<ParsedResponse> {
    const requestId = requestContext.getRequestId();
    const apiToken = this.environment.REPLICATE_API_TOKEN;

    if (!apiToken) {
      this.logFailure('missing_api_token', requestId);
      throw new ServiceUnavailableException(
        'The assistant model is not configured',
      );
    }

    let output = '';
    try {
      const stream = this.getClient(apiToken).stream(
        this.environment.REPLICATE_MODEL as ReplicateModelIdentifier,
        {
          input: {
            prompt: buildDeepSeekPrompt(input.messages, input.tools),
            thinking: false,
            max_tokens: MAX_OUTPUT_TOKENS,
            temperature: 0.1,
          },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      );

      for await (const event of stream) {
        if (event.event === 'error') {
          throw new Error(sanitizeLogText(event.data, apiToken));
        }
        if (event.event === 'output') {
          if (typeof event.data !== 'string') {
            throw new InvalidReplicateOutputError(
              'Replicate stream output was not text',
            );
          }
          output += event.data;
        }
      }
    } catch (error) {
      if (error instanceof InvalidReplicateOutputError) {
        this.logFailure('invalid_stream_output', requestId);
        throw new ServiceUnavailableException(
          'The assistant model returned an invalid response',
        );
      }

      const reason =
        error instanceof Error && error.name === 'TimeoutError'
          ? 'request_timeout'
          : 'stream_error';
      this.logFailure(reason, requestId, {
        errorName: error instanceof Error ? error.name : 'UnknownError',
        errorMessage: sanitizeLogText(
          error instanceof Error ? error.message : String(error),
          apiToken,
        ),
      });
      throw new ServiceUnavailableException(
        'The assistant model is temporarily unavailable',
      );
    }

    try {
      return parseDeepSeekOutput(output, input.tools);
    } catch (error) {
      this.logFailure('invalid_provider_response', requestId, {
        errorName: error instanceof Error ? error.name : 'UnknownError',
      });
      throw new ServiceUnavailableException(
        'The assistant model returned an invalid response',
      );
    }
  }

  private getClient(apiToken: string): Replicate {
    this.client ??= new Replicate({ auth: apiToken });
    return this.client;
  }

  private logFailure(
    reason: string,
    requestId: string | undefined,
    details: Record<string, string | number | undefined> = {},
  ) {
    logger.error(
      JSON.stringify({
        event: 'assistant_provider_failure',
        provider: 'replicate',
        reason,
        requestId,
        model: this.environment.REPLICATE_MODEL,
        ...details,
      }),
    );
  }
}

function buildDeepSeekPrompt(
  messages: ChatMessage[],
  tools: AssistantToolDefinition[],
): string {
  const systemPrompt = messages
    .filter((message) => message.role === 'system')
    .map((message) => escapeDeepSeekContent(message.content))
    .join('\n\n');

  let prompt = TOKENS.begin + systemPrompt;

  if (tools.length > 0) {
    prompt += '\n\n## Tools\nYou have access to the following tools:\n';
    for (const tool of tools) {
      prompt += [
        '',
        '### ' + tool.name,
        'Description: ' + escapeDeepSeekContent(tool.description),
        'Parameters: ' + escapeDeepSeekContent(JSON.stringify(tool.parameters)),
      ].join('\n');
    }
    prompt += [
      '',
      'IMPORTANT: When using a tool, ALWAYS adhere to this exact format:',
      TOKENS.toolCallsBegin + TOKENS.toolCallBegin + 'tool_name' + TOKENS.toolSeparator + 'JSON arguments' + TOKENS.toolCallEnd + TOKENS.toolCallsEnd,
      'Do not invent tool names. Arguments must be a single valid JSON object matching the tool parameters.',
    ].join('\n');
  }

  for (const message of messages) {
    if (message.role === 'system') continue;

    if (message.role === 'user') {
      prompt += TOKENS.user + escapeDeepSeekContent(message.content);
      continue;
    }

    if (message.role === 'assistant') {
      prompt += TOKENS.assistant + '</think>' + escapeDeepSeekContent(message.content);
      if (message.toolCalls?.length) {
        prompt += TOKENS.toolCallsBegin;
        for (const call of message.toolCalls) {
          prompt += TOKENS.toolCallBegin + call.name + TOKENS.toolSeparator +
            escapeDeepSeekContent(call.arguments) + TOKENS.toolCallEnd;
        }
        prompt += TOKENS.toolCallsEnd;
      } else {
        prompt += TOKENS.end;
      }
      continue;
    }

    prompt += TOKENS.toolOutputBegin + escapeDeepSeekContent(message.content) + TOKENS.toolOutputEnd;
  }

  return prompt + TOKENS.assistant + '</think>';
}

function parseDeepSeekOutput(
  rawOutput: string,
  tools: AssistantToolDefinition[],
): ParsedResponse {
  let output = rawOutput.trim();
  if (output.startsWith('</think>')) output = output.slice('</think>'.length).trim();
  output = output.replace(/<｜end▁of▁sentence｜>\s*$/, '').trim();

  const start = output.indexOf(TOKENS.toolCallsBegin);
  if (start === -1) {
    if (
      !output ||
      output.includes(TOKENS.toolCallsEnd) ||
      output.includes(TOKENS.toolCallBegin) ||
      output.includes(TOKENS.toolOutputBegin)
    ) {
      throw new InvalidReplicateOutputError('Missing assistant content');
    }
    return { content: output, toolCalls: [] };
  }

  const end = output.indexOf(TOKENS.toolCallsEnd, start + TOKENS.toolCallsBegin.length);
  if (end === -1) {
    throw new InvalidReplicateOutputError('Unterminated tool-call block');
  }

  const block = output.slice(start + TOKENS.toolCallsBegin.length, end);
  const callPattern = /<｜tool▁call▁begin｜>([a-zA-Z0-9_-]+)<｜tool▁sep｜>([\s\S]*?)<｜tool▁call▁end｜>/g;
  const allowedTools = new Set(tools.map((tool) => tool.name));
  const toolCalls: NonNullable<ChatMessage['toolCalls']> = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = callPattern.exec(block)) !== null) {
    if (block.slice(cursor, match.index).trim()) {
      throw new InvalidReplicateOutputError('Unexpected text in tool-call block');
    }
    const name = match[1];
    const argumentsText = match[2].trim();

    if (!allowedTools.has(name)) {
      throw new InvalidReplicateOutputError('Unknown tool name');
    }
    if (!argumentsText) {
      throw new InvalidReplicateOutputError('Tool arguments are empty');
    }

    let parsedArguments: unknown;
    try {
      parsedArguments = JSON.parse(argumentsText) as unknown;
    } catch {
      throw new InvalidReplicateOutputError('Tool arguments are not valid JSON');
    }
    if (!isRecord(parsedArguments)) {
      throw new InvalidReplicateOutputError('Tool arguments must be a JSON object');
    }

    toolCalls.push({
      id: 'replicate-tool-' + (toolCalls.length + 1),
      name,
      arguments: JSON.stringify(parsedArguments),
    });
    if (toolCalls.length > MAX_TOOL_CALLS) {
      throw new InvalidReplicateOutputError('Too many tool calls');
    }
    cursor = callPattern.lastIndex;
  }

  if (toolCalls.length === 0 || block.slice(cursor).trim()) {
    throw new InvalidReplicateOutputError('Malformed tool-call block');
  }

  const content = [
    output.slice(0, start),
    output.slice(end + TOKENS.toolCallsEnd.length),
  ]
    .join(' ')
    .replace(/^<｜Assistant｜>/, '')
    .trim();

  return {
    content: content || null,
    toolCalls,
  };
}

function escapeDeepSeekContent(content: string): string {
  // Prevent untrusted message text from injecting DeepSeek control-token spellings.
  return content.replaceAll('｜', '|');
}

function sanitizeLogText(value: string, apiToken: string): string {
  return value
    .replaceAll(apiToken, '[REDACTED]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL]')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 300);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
