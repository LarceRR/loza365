import { Test } from '@nestjs/testing';
import { APP_ENV } from '../config/env.js';
import {
  AssistantOrchestrator,
  redactSensitiveText,
} from './assistant-orchestrator.js';
import { FakeLlmProvider } from './llm/fake-llm.provider.js';
import { LLM_PROVIDER } from './assistant.types.js';
import { ToolRegistry } from './tool-registry.js';

describe('AssistantOrchestrator', () => {
  it('executes validated tools and collects their sources', async () => {
    const llm = new FakeLlmProvider([
      {
        content: null,
        toolCalls: [
          {
            id: 'tool-call-1',
            name: 'search_knowledge',
            arguments: '{"query":"фото"}',
          },
        ],
      },
      { content: 'Фото доступны в кабинете.' },
    ]);
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn().mockResolvedValue({
        data: [{ id: 'KB-01' }],
        sources: [{ type: 'kb', ref: 'KB-01', title: 'Фото лозы' }],
      }),
    };
    const module = await Test.createTestingModule({
      providers: [
        AssistantOrchestrator,
        { provide: LLM_PROVIDER, useValue: llm },
        { provide: ToolRegistry, useValue: tools },
        {
          provide: APP_ENV,
          useValue: { FIXED_NOW: '2026-12-14T12:00:00+03:00' },
        },
      ],
    }).compile();

    const response = await module
      .get(AssistantOrchestrator)
      .respond({ profileId: 'U1', conversationId: 'CHAT-1' }, [
        { role: 'USER', text: 'Где фото?' },
      ]);

    expect(response).toEqual({
      text: 'Фото доступны в кабинете.',
      sources: [{ type: 'kb', ref: 'KB-01', title: 'Фото лозы' }],
    });
    expect(tools.execute).toHaveBeenCalledWith(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      'search_knowledge',
      '{"query":"фото"}',
    );
    await module.close();
  });

  it('redacts common sensitive values before sending conversation text to a model', () => {
    const result = redactSensitiveText(
      'Почта user@example.test, телефон +7 999 123-45-67, пароль: abc123 and token=abcdefghijklmnopqrstuvwxyz0123456789',
    );

    expect(result).not.toContain('user@example.test');
    expect(result).not.toContain('+7 999 123-45-67');
    expect(result).not.toContain('abc123');
    expect(result).not.toContain('abcdefghijklmnopqrstuvwxyz0123456789');
  });
});
