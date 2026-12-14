import { z } from 'zod';
import { defineAssistantTool } from './assistant.types.js';
import { ToolRegistry } from './tool-registry.js';

describe('ToolRegistry', () => {
  it('rejects malformed or extra arguments without calling the tool', async () => {
    const execute = vi.fn().mockResolvedValue({ data: { ok: true } });
    const registry = new ToolRegistry({
      all: () => [
        defineAssistantTool({
          name: 'read_only_test',
          description: 'test',
          schema: z.object({ query: z.string() }).strict(),
          execute: async (_context, args) => execute(args),
        }),
      ],
    });

    await expect(
      registry.execute(
        { profileId: 'U1', conversationId: 'CHAT-1' },
        'read_only_test',
        '{"query":"ok","profileId":"U2"}',
      ),
    ).resolves.toEqual({ data: { error: 'TOOL_FAILED' } });
    await expect(
      registry.execute(
        { profileId: 'U1', conversationId: 'CHAT-1' },
        'read_only_test',
        '{',
      ),
    ).resolves.toEqual({ data: { error: 'TOOL_FAILED' } });
    expect(execute).not.toHaveBeenCalled();
  });
});
