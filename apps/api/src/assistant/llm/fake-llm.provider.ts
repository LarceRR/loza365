import type { ChatMessage, LlmProvider } from '../assistant.types.js';

export class FakeLlmProvider implements LlmProvider {
  constructor(
    private readonly responses: Array<{
      content: string | null;
      toolCalls?: NonNullable<ChatMessage['toolCalls']>;
    }>,
  ) {}

  async chat() {
    const response = this.responses.shift();
    if (!response) throw new Error('FakeLlmProvider has no scripted response');
    return { content: response.content, toolCalls: response.toolCalls ?? [] };
  }
}
