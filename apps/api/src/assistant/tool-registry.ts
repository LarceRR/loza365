import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { AssistantTools } from './tools/assistant-tools.js';
import type {
  AssistantTool,
  AssistantToolContext,
  ToolResult,
} from './assistant.types.js';

const logger = new Logger('ToolRegistry');

@Injectable()
export class ToolRegistry {
  private readonly tools: AssistantTool[];

  constructor(
    @Inject(AssistantTools) assistantTools: Pick<AssistantTools, 'all'>,
  ) {
    this.tools = assistantTools.all();
  }

  definitions() {
    return this.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: z.toJSONSchema(tool.schema) as Record<string, unknown>,
    }));
  }

  async execute(
    context: AssistantToolContext,
    name: string,
    rawArguments: string,
  ): Promise<ToolResult> {
    const tool = this.tools.find((candidate) => candidate.name === name);
    if (!tool) return { data: { error: 'TOOL_FAILED' } };

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawArguments);
    } catch {
      return { data: { error: 'TOOL_FAILED' } };
    }
    const parsed = tool.schema.safeParse(parsedJson);
    if (!parsed.success) return { data: { error: 'TOOL_FAILED' } };

    try {
      const result = await tool.execute(context, parsed.data);
      return boundedResult(result);
    } catch {
      logger.error(`Tool execution failed: ${tool.name}`);
      return { data: { error: 'TOOL_FAILED' } };
    }
  }
}

function boundedResult(result: ToolResult): ToolResult {
  const serialized = JSON.stringify(result.data);
  if (serialized.length <= 8_000) return result;
  return {
    data: { error: 'RESULT_TOO_LARGE' },
    sources: result.sources?.slice(0, 3),
  };
}
