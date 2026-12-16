import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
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
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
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
    if (!tool) {
      await this.recordToolAudit(context, name, 'FAILURE', 'UNKNOWN_TOOL');
      return { data: { error: 'TOOL_FAILED' } };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawArguments);
    } catch {
      await this.recordToolAudit(context, name, 'FAILURE', 'INVALID_JSON');
      return { data: { error: 'TOOL_FAILED' } };
    }
    const parsed = tool.schema.safeParse(parsedJson);
    if (!parsed.success) {
      await this.recordToolAudit(context, name, 'FAILURE', 'INVALID_ARGUMENTS');
      return { data: { error: 'TOOL_FAILED' } };
    }

    try {
      const result = boundedResult(await tool.execute(context, parsed.data));
      await this.recordToolAudit(context, name, 'SUCCESS', 'EXECUTED');
      return result;
    } catch {
      logger.error(`Tool execution failed: ${tool.name}`);
      await this.recordToolAudit(context, name, 'FAILURE', 'EXECUTION_FAILED');
      return { data: { error: 'TOOL_FAILED' } };
    }
  }

  private async recordToolAudit(
    context: AssistantToolContext,
    toolName: string,
    outcome: 'SUCCESS' | 'FAILURE',
    code: string,
  ) {
    try {
      await this.prisma.$transaction(async (tx) => this.audit.record(tx, {
        actorId: context.profileId,
        action: 'ASSISTANT_TOOL_CALL',
        entity: 'CONVERSATION',
        entityId: context.conversationId,
        outcome,
        details: { toolName, code },
      }));
    } catch {
      logger.error('Failed to persist assistant tool audit event');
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
