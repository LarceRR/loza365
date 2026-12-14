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

  it('returns a server-created confirmation card when a proposal tool succeeds', async () => {
    const expiresAt = '2026-12-14T12:10:00.000Z';
    const llm = new FakeLlmProvider([
      {
        content: null,
        toolCalls: [
          {
            id: 'tool-call-change-1',
            name: 'propose_profile_name_change',
            arguments: '{"newFullName":"Пётр Петров"}',
          },
        ],
      },
      { content: 'Проверьте карточку. Изменение произойдёт после подтверждения.' },
    ]);
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn().mockResolvedValue({
        data: {
          status: 'confirmation_required',
          actionId: '00000000-0000-4000-8000-000000000001',
          expiresAt,
          diff: {
            label: 'ФИО профиля',
            oldValue: 'Иван Иванов',
            newValue: 'Пётр Петров',
            pdfReissue: false,
          },
        },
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
        { role: 'USER', text: 'Измените ФИО на Пётр Петров' },
      ]);

    expect(response.text).toContain('Данные ещё не изменены');
    expect(response.text).not.toContain('Изменение выполнено');
    expect(response.confirmationCard).toEqual({
      actionId: '00000000-0000-4000-8000-000000000001',
      status: 'PENDING',
      label: 'ФИО профиля',
      oldValue: 'Иван Иванов',
      newValue: 'Пётр Петров',
      pdfReissue: false,
      expiresAt,
    });
    expect(tools.execute).toHaveBeenCalledWith(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      'propose_profile_name_change',
      '{"newFullName":"Пётр Петров"}',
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
