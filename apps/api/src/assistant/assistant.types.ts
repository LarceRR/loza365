import type { z } from 'zod';

export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ChatMessage {
  role: ChatRole;
  content: string;
  toolCallId?: string;
  toolCalls?: {
    id: string;
    name: string;
    arguments: string;
  }[];
}

export interface AssistantToolContext {
  profileId: string;
  conversationId: string;
  assistantTaskId?: string;
}

export interface AssistantSource {
  type: 'kb' | 'db';
  ref: string;
  title: string;
}

export interface AssistantQuestionnaireAnswer {
  questionnaireId: string;
  question: string;
  selections: { id: string; label: string }[];
}

export interface AssistantQuestionnaire {
  id: string;
  question: string;
  selectionMode: 'single' | 'multiple';
  options: { id: string; label: string; description: string }[];
  submitLabel?: string;
}

export interface AssistantConfirmationCard {
  actionId: string;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED' | 'FAILED';
  label: string;
  oldValue: string | null;
  newValue: string;
  pdfReissue: boolean;
  expiresAt: string;
  result?: {
    changed: string[];
    pending: string[];
    jobId: string | null;
  };
}

export interface ToolResult {
  data: unknown;
  sources?: AssistantSource[];
}

export interface AssistantTool<TSchema extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  schema: TSchema;
  execute(context: AssistantToolContext, args: unknown): Promise<ToolResult>;
}

export function defineAssistantTool<TSchema extends z.ZodType>(tool: {
  name: string;
  description: string;
  schema: TSchema;
  execute(
    context: AssistantToolContext,
    args: z.infer<TSchema>,
  ): Promise<ToolResult>;
}): AssistantTool {
  return {
    ...tool,
    async execute(context, rawArgs) {
      const parsed = tool.schema.safeParse(rawArgs);
      if (!parsed.success) throw new Error('Invalid tool arguments');
      return tool.execute(context, parsed.data);
    },
  };
}

export interface LlmProvider {
  chat(input: {
    messages: ChatMessage[];
    tools: {
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    }[];
  }): Promise<{
    content: string | null;
    toolCalls: NonNullable<ChatMessage['toolCalls']>;
  }>;
}

export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
