import { Test } from '@nestjs/testing';
import { Logger } from '@nestjs/common';
import { APP_ENV } from '../config/env.js';
import {
  AssistantOrchestrator,
  redactSensitiveText,
} from './assistant-orchestrator.js';
import { FakeLlmProvider } from './llm/fake-llm.provider.js';
import { LLM_PROVIDER } from './assistant.types.js';
import { ToolRegistry } from './tool-registry.js';

describe('AssistantOrchestrator', () => {
  it('does not log raw tool arguments or personal data returned by tools', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const llm = new FakeLlmProvider([
      {
        content: null,
        toolCalls: [{
          id: 'tool-call-private',
          name: 'get_certificate',
          arguments: JSON.stringify({ code: 'PRIVATE-CODE-123', fullName: 'Анна Иванова' }),
        }],
      },
      { content: 'Сертификат найден.' },
    ]);
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn().mockResolvedValue({
        data: { recipientName: 'Анна Иванова', code: 'PRIVATE-CODE-123' },
      }),
    };
    const module = await Test.createTestingModule({
      providers: [
        AssistantOrchestrator,
        { provide: LLM_PROVIDER, useValue: llm },
        { provide: ToolRegistry, useValue: tools },
        { provide: APP_ENV, useValue: { FIXED_NOW: '2026-12-14T12:00:00+03:00' } },
      ],
    }).compile();

    await module.get(AssistantOrchestrator).respond(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      [{ role: 'USER', text: 'Проверьте сертификат' }],
    );

    const logged = log.mock.calls.map(([message]) => String(message)).join('\n');
    expect(logged).not.toContain('Анна Иванова');
    expect(logged).not.toContain('PRIVATE-CODE-123');
    expect(logged).toContain('get_certificate');
    expect(logged).toContain('assistant_tool_result');
    log.mockRestore();
    await module.close();
  });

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

  it('returns a native questionnaire card from the questionnaire tool', async () => {
    const llm = new FakeLlmProvider([
      {
        content: null,
        toolCalls: [{
          id: 'tool-call-questionnaire',
          name: 'questionnaire',
          arguments: JSON.stringify({
            question: 'Где именно пропали фотографии?',
            selectionMode: 'single',
            options: [
              { id: 'cabinet', label: 'В личном кабинете', description: 'Проверить фотографии в вашем кабинете.' },
              { id: 'telegram', label: 'В Telegram', description: 'Проверить отправку фотографий в мессенджер.' },
            ],
          }),
        }],
      },
      { content: 'Выберите, где фотографии не отображаются.' },
    ]);
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn().mockResolvedValue({
        data: {
          status: 'ready',
          questionnaire: {
            id: 'question-1',
            question: 'Где именно пропали фотографии?',
            selectionMode: 'single',
            options: [
              { id: 'cabinet', label: 'В личном кабинете', description: 'Проверить фотографии в вашем кабинете.' },
              { id: 'telegram', label: 'В Telegram', description: 'Проверить отправку фотографий в мессенджер.' },
            ],
          },
        },
      }),
    };
    const module = await Test.createTestingModule({
      providers: [
        AssistantOrchestrator,
        { provide: LLM_PROVIDER, useValue: llm },
        { provide: ToolRegistry, useValue: tools },
        { provide: APP_ENV, useValue: { FIXED_NOW: '2026-12-14T12:00:00+03:00' } },
      ],
    }).compile();

    const response = await module.get(AssistantOrchestrator).respond(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      [{ role: 'USER', text: 'Не могу найти фото' }],
    );

    expect(response.questionnaire).toEqual({
      id: 'question-1',
      question: 'Где именно пропали фотографии?',
      selectionMode: 'single',
      options: [
        { id: 'cabinet', label: 'В личном кабинете', description: 'Проверить фотографии в вашем кабинете.' },
        { id: 'telegram', label: 'В Telegram', description: 'Проверить отправку фотографий в мессенджер.' },
      ],
    });
    await module.close();
  });

  it('uses the client certificate list before asking for a certificate number', async () => {
    const llm = new FakeLlmProvider([
      {
        content: null,
        toolCalls: [
          {
            id: 'tool-call-list-certificates',
            name: 'list_my_certificates',
            arguments: '{}',
          },
        ],
      },
      {
        content: null,
        toolCalls: [
          {
            id: 'tool-call-photo-diagnostics',
            name: 'get_photo_diagnostics',
            arguments: '{"certificateNumber":"LZ-26-7317"}',
          },
        ],
      },
      { content: 'Фото по сертификату LZ-26-7317 проходит проверку.' },
    ]);
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn()
        .mockResolvedValueOnce({
          data: [{
            code: 'LZ-26-7317',
            role: 'OWNER',
            activated: true,
            label: { code: 'LZ-26-7317', name: 'Иван', plot: 'А', row: 3, bush: 8 },
          }],
          sources: [],
        })
        .mockResolvedValueOnce({
          data: { certificateNumber: 'LZ-26-7317', photos: [], handoff: null },
          sources: [],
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
        { role: 'USER', text: 'Почему не пришли мои фотографии?' },
      ]);

    expect(response.text).toContain('LZ-26-7317');
    expect(tools.execute).toHaveBeenNthCalledWith(
      1,
      { profileId: 'U1', conversationId: 'CHAT-1' },
      'list_my_certificates',
      '{}',
    );
    expect(tools.execute).toHaveBeenNthCalledWith(
      2,
      { profileId: 'U1', conversationId: 'CHAT-1' },
      'get_photo_diagnostics',
      '{"certificateNumber":"LZ-26-7317"}',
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


  it('lets the model decide when to ask and preserves questionnaire answers in conversation context', async () => {
    let capturedMessages: Array<{ role: string; content: string }> = [];
    const llm = {
      chat: vi.fn(async (input: { messages: Array<{ role: string; content: string }> }) => {
        capturedMessages = input.messages;
        return {
          content: 'Почта для доставки относится к данным заказа, а не к логину.',
          toolCalls: [],
        };
      }),
    };
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn(),
    };
    const module = await Test.createTestingModule({
      providers: [
        AssistantOrchestrator,
        { provide: LLM_PROVIDER, useValue: llm },
        { provide: ToolRegistry, useValue: tools },
        { provide: APP_ENV, useValue: { FIXED_NOW: '2026-12-16T12:00:00+03:00' } },
      ],
    }).compile();

    const response = await module.get(AssistantOrchestrator).respond(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      [
        { role: 'USER', text: 'Поможешь поменять почту?' },
        { role: 'ASSISTANT', text: 'Выберите назначение почты.' },
        {
          role: 'USER',
          text: 'Почту для доставки или подарка',
          questionnaireAnswer: {
            questionnaireId: 'email-question',
            question: 'Какую почту нужно изменить?',
            selections: [{
              id: 'delivery_or_gift_email',
              label: 'Почту для доставки или подарка',
            }],
          },
        },
      ],
    );

    const systemMessage = capturedMessages.find((message) => message.role === 'system');
    const conversation = capturedMessages.map((message) => message.content).join('\n');
    expect(systemMessage?.content).toContain('Если нужно выбрать один из нескольких найденных сертификатов');
    expect(systemMessage?.content).toContain('Если вариантов нет и требуется свободный ответ клиента');
    expect(conversation).toContain('[delivery_or_gift_email] Почту для доставки или подарка');
    expect(conversation).toContain('продолжай сценарий без повторного уточнения');
    expect(response.text).toBe('Почта для доставки относится к данным заказа, а не к логину.');
    expect(tools.execute).not.toHaveBeenCalled();
    await module.close();
  });

  it('does not inspect punctuation or rewrite a plain model response in the orchestrator', async () => {
    const questionText = 'Какой из вариантов подходит вам?';
    const llm = new FakeLlmProvider([{ content: questionText, toolCalls: [] }]);
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn(),
    };
    const module = await Test.createTestingModule({
      providers: [
        AssistantOrchestrator,
        { provide: LLM_PROVIDER, useValue: llm },
        { provide: ToolRegistry, useValue: tools },
        { provide: APP_ENV, useValue: { FIXED_NOW: '2026-12-16T12:00:00+03:00' } },
      ],
    }).compile();

    const response = await module.get(AssistantOrchestrator).respond(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      [{ role: 'USER', text: 'Нужна помощь с заказом.' }],
    );

    expect(response.text).toBe(questionText);
    expect(response.questionnaire).toBeUndefined();
    expect(tools.execute).not.toHaveBeenCalled();
    await module.close();
  });

  it('localizes legacy role labels in previous assistant messages and final replies', async () => {
    let capturedMessages: Array<{ role: string; content: string }> = [];
    const llm = {
      chat: vi.fn(async (input: { messages: Array<{ role: string; content: string }> }) => {
        capturedMessages = input.messages;
        return { content: 'Доступ: BUYER, OWNER, buyer и owner.', toolCalls: [] };
      }),
    };
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn(),
    };
    const module = await Test.createTestingModule({
      providers: [
        AssistantOrchestrator,
        { provide: LLM_PROVIDER, useValue: llm },
        { provide: ToolRegistry, useValue: tools },
        { provide: APP_ENV, useValue: { FIXED_NOW: '2026-12-17T12:00:00+03:00' } },
      ],
    }).compile();

    const response = await module.get(AssistantOrchestrator).respond(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      [
        { role: 'USER', text: 'Покажите мои сертификаты.' },
        { role: 'ASSISTANT', text: 'Старая подпись: BUYER; OWNER.' },
        { role: 'MANAGER', text: 'Комментарий менеджера: BUYER; OWNER.' },
      ],
    );

    const previousAssistantMessage = capturedMessages.find(
      (message) => message.content.startsWith('Старая подпись:'),
    );
    const managerMessage = capturedMessages.find(
      (message) => message.content.startsWith('Комментарий менеджера:'),
    );
    expect(previousAssistantMessage?.content).toBe('Старая подпись: покупатель; владелец.');
    expect(managerMessage?.content).toBe('Комментарий менеджера: BUYER; OWNER.');
    expect(response.text).toBe('Доступ: покупатель, владелец, покупатель и владелец.');
    expect(response.text).not.toMatch(/\b(BUYER|OWNER)\b/);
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

  it('stops after photo diagnostics creates a manager handoff and returns its persisted notice', async () => {
    const handoffNotice = {
      id: 'SYSTEM-MESSAGE-53',
      sequence: '14',
      role: 'SYSTEM',
      text: 'Ваш вопрос передан менеджеру.',
      sentAt: new Date('2026-12-17T12:00:00.000Z'),
      meta: { type: 'HANDOFF_CREATED', ticketNumber: 53 },
    };
    const llm = {
      chat: vi.fn().mockResolvedValue({
        content: null,
        toolCalls: [{
          id: 'tool-call-photo-diagnostics',
          name: 'get_photo_diagnostics',
          arguments: JSON.stringify({ certificateNumber: 'LZ-26-7310' }),
        }, {
          id: 'tool-call-after-handoff',
          name: 'list_my_certificates',
          arguments: '{}',
        }],
      }),
    };
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn().mockResolvedValue({
        data: {
          available: true,
          managerReview: {
            created: true,
            status: 'Обращение создано',
            ticketNumber: 53,
            message: handoffNotice,
          },
        },
        sources: [],
      }),
    };
    const module = await Test.createTestingModule({
      providers: [
        AssistantOrchestrator,
        { provide: LLM_PROVIDER, useValue: llm },
        { provide: ToolRegistry, useValue: tools },
        { provide: APP_ENV, useValue: { FIXED_NOW: '2026-12-17T12:00:00+03:00' } },
      ],
    }).compile();

    const response = await module.get(AssistantOrchestrator).respond(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      [{ role: 'USER', text: 'Почему не пришло фото?' }],
    );

    expect(response).toEqual({
      text: 'Данные о фотографиях требуют проверки. Обращение передано менеджеру №53.',
      sources: [],
      handoffNotice,
    });
    expect(llm.chat).toHaveBeenCalledOnce();
    expect(tools.execute).toHaveBeenCalledOnce();
    await module.close();
  });

  it('returns the persisted handoff notice when create_handoff succeeds', async () => {
    const handoffNotice = {
      id: 'SYSTEM-MESSAGE-51',
      sequence: '12',
      role: 'SYSTEM',
      text: 'Ваш вопрос передан менеджеру.',
      sentAt: new Date('2026-12-17T09:00:00.000Z'),
      meta: { type: 'HANDOFF_CREATED', ticketNumber: 51 },
    };
    const llm = new FakeLlmProvider([{
      content: null,
      toolCalls: [{
        id: 'tool-call-handoff',
        name: 'create_handoff',
        arguments: JSON.stringify({
          summary: 'Проблема с фотографией',
          verifiedFacts: ['Статус фотографии не совпадает.'],
          openQuestion: 'Проверить фактическое состояние фотографии.',
        }),
      }],
    }]);
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn().mockResolvedValue({
        data: { created: true, ticketNumber: 51, message: handoffNotice },
      }),
    };
    const module = await Test.createTestingModule({
      providers: [
        AssistantOrchestrator,
        { provide: LLM_PROVIDER, useValue: llm },
        { provide: ToolRegistry, useValue: tools },
        { provide: APP_ENV, useValue: { FIXED_NOW: '2026-12-17T09:00:00+03:00' } },
      ],
    }).compile();

    const response = await module.get(AssistantOrchestrator).respond(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      [{ role: 'USER', text: 'Позовите менеджера.' }],
    );

    expect(response).toEqual({
      text: 'Обращение передано менеджеру №51.',
      sources: [],
      handoffNotice,
    });
    await module.close();
  });

});
