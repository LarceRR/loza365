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


  it('uses the questionnaire tool immediately for an ambiguous email change request', async () => {
    const llm = new FakeLlmProvider([]);
    const questionnaire = {
      id: 'email-question',
      question: 'Какую почту нужно изменить?',
      selectionMode: 'single' as const,
      options: [
        { id: 'login_email', label: 'Почту для входа в личный кабинет', description: 'Изменить адрес, с которым вы входите в аккаунт.' },
        { id: 'delivery_or_gift_email', label: 'Почту для доставки или подарка', description: 'Изменить адрес заказа или контакты получателя подарка.' },
      ],
    };
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn().mockResolvedValue({
        data: { status: 'ready', questionnaire },
      }),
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
      [{ role: 'USER', text: 'Поможешь поменять почту?' }],
    );

    expect(response.questionnaire).toEqual(questionnaire);
    expect(response.text).not.toContain('?');
    expect(tools.execute).toHaveBeenCalledWith(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      'questionnaire',
      expect.stringContaining('"question":"Какую почту нужно изменить?"'),
    );
    await module.close();
  });

  it('does not ask again after the customer selects delivery or gift email', async () => {
    const llm = new FakeLlmProvider([]);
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
        { role: 'ASSISTANT', text: 'Выберите подходящий вариант.' },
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

    expect(response.text).toContain('не о почте для входа');
    expect(response.text).toContain('через менеджера');
    expect(response.text).not.toContain('?');
    expect(tools.execute).not.toHaveBeenCalled();
    await module.close();
  });

  it('starts the protected form when the customer selects login email', async () => {
    const llm = new FakeLlmProvider([]);
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn().mockResolvedValue({
        data: {
          requestId: '00000000-0000-4000-8000-000000000001',
          status: 'STARTED',
          url: '/account/email-change?req=00000000-0000-4000-8000-000000000001',
        },
      }),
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
      [{
        role: 'USER',
        text: 'Почту для входа в личный кабинет',
        questionnaireAnswer: {
          questionnaireId: 'email-question',
          question: 'Какую почту нужно изменить?',
          selections: [{
            id: 'login_email',
            label: 'Почту для входа в личный кабинет',
          }],
        },
      }],
    );

    expect(tools.execute).toHaveBeenCalledWith(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      'start_login_email_change',
      '{}',
    );
    expect(response.actionLink).toEqual({
      label: 'Открыть защищённую форму смены почты',
      url: '/account/email-change?req=00000000-0000-4000-8000-000000000001',
    });
    expect(response.text).not.toContain('?');
    await module.close();
  });

  it('repairs a plain-text clarification by requiring the questionnaire tool', async () => {
    const llm = new FakeLlmProvider([
      { content: 'Какой именно заказ нужно проверить?', toolCalls: [] },
      {
        content: null,
        toolCalls: [{
          id: 'forced-questionnaire',
          name: 'questionnaire',
          arguments: JSON.stringify({
            question: 'Какой заказ нужно проверить?',
            selectionMode: 'single',
            options: [
              { id: 'status', label: 'Статус заказа', description: 'Проверить состояние заказа и его этап.' },
              { id: 'payment', label: 'Оплата заказа', description: 'Проверить, поступила ли оплата заказа.' },
            ],
          }),
        }],
      },
      { content: 'Выберите подходящий вариант на карточке.' },
    ]);
    const questionnaire = {
      id: 'question-repaired',
      question: 'Какой заказ нужно проверить?',
      selectionMode: 'single' as const,
      options: [
        { id: 'status', label: 'Статус заказа', description: 'Проверить состояние заказа и его этап.' },
        { id: 'payment', label: 'Оплата заказа', description: 'Проверить, поступила ли оплата заказа.' },
      ],
    };
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn().mockResolvedValue({
        data: { status: 'ready', questionnaire },
      }),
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

    expect(response.questionnaire).toEqual(questionnaire);
    expect(response.text).not.toContain('?');
    expect(tools.execute).toHaveBeenCalledWith(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      'questionnaire',
      expect.any(String),
    );
    await module.close();
  });


  it('forces another questionnaire when the model asks a new question after showing a card', async () => {
    const llm = new FakeLlmProvider([
      {
        content: null,
        toolCalls: [{
          id: 'first-questionnaire',
          name: 'questionnaire',
          arguments: JSON.stringify({
            question: 'Что вас интересует?',
            selectionMode: 'single',
            options: [
              { id: 'order', label: 'Заказ', description: 'Разобраться с текущим заказом.' },
              { id: 'account', label: 'Аккаунт', description: 'Получить помощь с личным кабинетом.' },
            ],
          }),
        }],
      },
      { content: 'Нужно ли подключить менеджера?', toolCalls: [] },
      {
        content: null,
        toolCalls: [{
          id: 'second-questionnaire',
          name: 'questionnaire',
          arguments: JSON.stringify({
            question: 'Как продолжить?',
            selectionMode: 'single',
            options: [
              { id: 'assistant', label: 'Продолжить с ассистентом', description: 'Остаться в текущем диалоге.' },
              { id: 'manager', label: 'Подключить менеджера', description: 'Передать вопрос сотруднику поддержки.' },
            ],
          }),
        }],
      },
      { content: 'Выберите один из вариантов на карточке.' },
    ]);
    const questionnaires = [
      {
        id: 'first',
        question: 'Что вас интересует?',
        selectionMode: 'single' as const,
        options: [
          { id: 'order', label: 'Заказ', description: 'Разобраться с текущим заказом.' },
          { id: 'account', label: 'Аккаунт', description: 'Получить помощь с личным кабинетом.' },
        ],
      },
      {
        id: 'second',
        question: 'Как продолжить?',
        selectionMode: 'single' as const,
        options: [
          { id: 'assistant', label: 'Продолжить с ассистентом', description: 'Остаться в текущем диалоге.' },
          { id: 'manager', label: 'Подключить менеджера', description: 'Передать вопрос сотруднику поддержки.' },
        ],
      },
    ];
    const tools = {
      definitions: vi.fn().mockReturnValue([]),
      execute: vi.fn()
        .mockResolvedValueOnce({ data: { status: 'ready', questionnaire: questionnaires[0] } })
        .mockResolvedValueOnce({ data: { status: 'ready', questionnaire: questionnaires[1] } }),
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
      [{ role: 'USER', text: 'Хочу получить консультацию.' }],
    );

    expect(response.text).not.toContain('?');
    expect(response.questionnaire).toEqual(questionnaires[1]);
    expect(tools.execute).toHaveBeenCalledTimes(2);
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
