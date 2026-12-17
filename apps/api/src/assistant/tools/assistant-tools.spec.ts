import { AssistantTools } from './assistant-tools.js';
import type { KnowledgeService } from '../../knowledge/knowledge.service.js';
import type { CertificatesService } from '../../certificates/certificates.service.js';
import type { OrdersService } from '../../orders/orders.service.js';
import type { ChangeRequestsService } from '../../change-requests/change-requests.service.js';
import type { PhotosService } from '../../photos/photos.service.js';
import type { HandoffService } from '../../handoff/handoff.service.js';
import type { EmailChangeService } from '../../email-change/email-change.service.js';

function createToolSet(overrides: {
  certificates?: Record<string, unknown>;
  orders?: Record<string, unknown>;
  photos?: Record<string, unknown>;
  changes?: Record<string, unknown>;
} = {}) {
  const assistantTools = new AssistantTools(
    {} as KnowledgeService,
    (overrides.certificates ?? {}) as unknown as CertificatesService,
    (overrides.orders ?? {}) as unknown as OrdersService,
    (overrides.changes ?? {}) as unknown as ChangeRequestsService,
    (overrides.photos ?? {}) as unknown as PhotosService,
    {} as HandoffService,
    {} as EmailChangeService,
  );
  return assistantTools.all();
}

function findTool(
  tools: ReturnType<AssistantTools['all']>,
  name: string,
) {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`Missing assistant tool: ${name}`);
  return tool;
}

const context = { profileId: 'PROFILE-1', conversationId: 'CHAT-1' };

describe('AssistantTools customer-facing data', () => {
  it('exposes typed given-name and full-name operations for the model to choose', async () => {
    const proposeProfileNameChange = vi.fn().mockResolvedValue({
      status: 'confirmation_required',
      diff: {
        oldValue: 'Орлова Мария Петровна',
        newValue: 'Орлова Анжелика Петровна',
      },
    });
    const tool = findTool(
      createToolSet({ changes: { proposeProfileNameChange } }),
      'propose_profile_name_change',
    );

    expect(tool.description).toContain('Самостоятельно определи по смыслу просьбы');
    expect(tool.schema.safeParse({
      scope: 'given_name',
      givenName: 'Анжелика',
    }).success).toBe(true);
    expect(tool.schema.safeParse({
      scope: 'full_name',
      fullName: 'Соколова Анжелика Игоревна',
    }).success).toBe(true);
    expect(tool.schema.safeParse({
      scope: 'full_name',
      givenName: 'Анжелика',
    }).success).toBe(false);

    await expect(tool.execute(context, {
      scope: 'given_name',
      givenName: 'Анжелика',
    })).resolves.toMatchObject({
      data: {
        status: 'confirmation_required',
        diff: { newValue: 'Орлова Анжелика Петровна' },
      },
    });
    expect(proposeProfileNameChange).toHaveBeenCalledWith(context, {
      scope: 'given_name',
      givenName: 'Анжелика',
    });
  });

  it('localizes certificate relationships and does not expose internal role values', async () => {
    const listForProfile = vi.fn().mockResolvedValue([
      {
        code: 'LZ-26-7316',
        role: 'BUYER',
        activated: true,
        label: {
          code: 'LZ-26-7316',
          orderId: 'ORD-4114',
          name: 'Нина Волкова',
          plot: 'Юг-1',
          row: 3,
          bush: 16,
        },
      },
      {
        code: 'LZ-26-7318',
        role: 'OWNER',
        activated: true,
        label: {
          code: 'LZ-26-7318',
          orderId: 'ORD-4114',
          name: 'Ирина Седова',
          plot: 'Юг-3',
          row: 3,
          bush: 18,
        },
      },
    ]);
    const tools = createToolSet({ certificates: { listForProfile } });
    const result = await findTool(tools, 'list_my_certificates').execute(context, {});

    expect(result.data).toEqual([
      expect.objectContaining({
        code: 'LZ-26-7316',
        relationshipLabel: 'Вы покупатель сертификата',
        canViewPhotos: false,
        activationLabel: 'Активирован',
      }),
      expect.objectContaining({
        code: 'LZ-26-7318',
        relationshipLabel: 'Вы владелец сертификата',
        canViewPhotos: true,
        activationLabel: 'Активирован',
      }),
    ]);
    const serialized = JSON.stringify(result.data);
    expect(serialized).not.toMatch(/\bBUYER\b|\bOWNER\b/);
    expect(serialized).not.toContain('"role"');
    expect(listForProfile).toHaveBeenCalledWith({
      profileId: 'PROFILE-1',
      role: 'CLIENT',
    });
  });

  it('localizes certificate status and edit restrictions instead of returning enum codes', async () => {
    const getByCode = vi.fn().mockResolvedValue({
      code: 'LZ-26-7318',
      status: 'ACTIVE',
      recipientName: 'Ирина Седова',
      recipientNameMode: 'NAMED',
      nameplateStage: 'MADE',
      editable: false,
      reason: 'PLATE_MADE',
    });
    const tools = createToolSet({ certificates: { getByCode } });
    const result = await findTool(tools, 'get_certificate').execute(context, {
      certificateNumber: 'LZ-26-7318',
    });

    expect(result.data).toEqual({
      available: true,
      certificateNumber: 'LZ-26-7318',
      activationLabel: 'Активирован',
      recipientName: 'Ирина Седова',
      recipientNameModeLabel: 'Имя указано заранее',
      nameplateStatusLabel: 'Табличка изготовлена',
      canChangeName: false,
      nameChangeGuidance: 'Табличка с именем уже изготовлена. Для изменения обратитесь к менеджеру.',
    });
    expect(JSON.stringify(result.data)).not.toMatch(
      /\b(ACTIVE|NAMED|MADE|PLATE_MADE)\b/,
    );
  });

  it('returns a neutral result for an inaccessible or unknown certificate', async () => {
    const getByCode = vi.fn().mockResolvedValue({
      error: 'NOT_FOUND_OR_FORBIDDEN',
    });
    const tools = createToolSet({ certificates: { getByCode } });
    const result = await findTool(tools, 'get_certificate').execute(context, {
      certificateNumber: 'LZ-UNKNOWN',
    });

    expect(result.data).toEqual({ available: false });
    expect(JSON.stringify(result.data)).not.toContain('NOT_FOUND_OR_FORBIDDEN');
  });

  it('localizes order item types and activation state', async () => {
    const getStatus = vi.fn().mockResolvedValue({
      orderId: 'ORD-4114',
      status: 'COMPLETED',
      paymentStatus: 'PAID',
      items: [
        { certificateCode: 'LZ-26-7316', type: 'GIFT', activated: true },
      ],
    });
    const tools = createToolSet({ orders: { getStatus } });
    const result = await findTool(tools, 'get_order_status').execute(context, {
      orderNumber: 'ORD-4114',
    });

    expect(result.data).toEqual({
      available: true,
      orderNumber: 'ORD-4114',
      statusLabel: 'Выполнен',
      paymentStatusLabel: 'Оплачена',
      items: [
        {
          certificateNumber: 'LZ-26-7316',
          typeLabel: 'Подарочный сертификат',
          activationLabel: 'Активирован',
        },
      ],
    });
    expect(JSON.stringify(result.data)).not.toMatch(
      /\b(COMPLETED|PAID|GIFT)\b/,
    );
  });

  it('answers Telegram connection questions without requesting a certificate or running photo diagnostics', async () => {
    const getTelegramConnectionStatus = vi.fn().mockResolvedValue({
      connected: true,
      statusLabel: 'Telegram-бот подключён к вашему аккаунту.',
    });
    const getDiagnostics = vi.fn();
    const tools = createToolSet({
      photos: { getTelegramConnectionStatus, getDiagnostics },
    });
    const result = await findTool(tools, 'get_telegram_connection_status').execute(
      context,
      {},
    );

    expect(result.data).toEqual({
      connected: true,
      statusLabel: 'Telegram-бот подключён к вашему аккаунту.',
    });
    expect(getTelegramConnectionStatus).toHaveBeenCalledWith('PROFILE-1');
    expect(getDiagnostics).not.toHaveBeenCalled();
  });

  it('preserves the persisted manager handoff notice from photo diagnostics', async () => {
    const message = {
      id: 'SYSTEM-MESSAGE-53',
      sequence: '14',
      role: 'SYSTEM',
      text: 'Ваш вопрос передан менеджеру.',
      sentAt: new Date('2026-12-17T12:00:00.000Z'),
      meta: { type: 'HANDOFF_CREATED', ticketNumber: 53 },
    };
    const getDiagnostics = vi.fn().mockResolvedValue({
      certificateNumber: 'LZ-TEST-1',
      currentVine: null,
      photos: [],
      telegramConnected: false,
      historicalPhotosNotShown: false,
      handoff: {
        created: true,
        ticketNumber: 53,
        status: 'OPEN',
        assigned: false,
        message,
      },
      hasPhotos: false,
      guidance: 'Данные требуют проверки менеджером. Обращение сохранено.',
    });
    const tools = createToolSet({ photos: { getDiagnostics } });
    const result = await findTool(tools, 'get_photo_diagnostics').execute(
      context,
      { certificateNumber: 'LZ-TEST-1' },
    );

    expect(result.data).toMatchObject({
      managerReview: {
        created: true,
        status: 'Обращение создано',
        ticketNumber: 53,
        message,
      },
    });
  });

  it('hides photo diagnostics enum values while preserving verified descriptions', async () => {
    const getDiagnostics = vi.fn().mockResolvedValue({
      certificateNumber: 'LZ-26-7318',
      currentVine: { variety: 'Мерло', plot: 'Юг-3', row: 3, bush: 18 },
      photos: [
        {
          stage: 'VINEYARD',
          capturedAtMoscow: '17 декабря 2026 г., 10:00',
          reviewStatus: 'APPROVED',
          reviewDescription: 'Снимок прошёл проверку.',
          scheduledPublicationAtMoscow: null,
          deliveries: [
            {
              channel: 'CABINET',
              status: 'VISIBLE',
              reason: null,
              description: 'Фото видно в личном кабинете.',
              nextAttemptAtMoscow: null,
            },
          ],
        },
      ],
      telegramConnected: false,
      historicalPhotosNotShown: false,
      handoff: null,
      hasPhotos: true,
      guidance: null,
    });
    const tools = createToolSet({ photos: { getDiagnostics } });
    const result = await findTool(tools, 'get_photo_diagnostics').execute(context, {
      certificateNumber: 'LZ-26-7318',
    });

    expect(result.data).toEqual({
      available: true,
      certificateNumber: 'LZ-26-7318',
      currentVine: { variety: 'Мерло', plot: 'Юг-3', row: 3, bush: 18 },
      photos: [
        {
          stageLabel: 'Фото лозы',
          capturedAtMoscow: '17 декабря 2026 г., 10:00',
          reviewDescription: 'Снимок прошёл проверку.',
          scheduledPublicationAtMoscow: null,
          deliveries: [
            {
              channel: 'личный кабинет',
              description: 'Фото видно в личном кабинете.',
              nextAttemptAtMoscow: null,
            },
          ],
        },
      ],
      telegramConnected: false,
      historicalPhotosNotShown: false,
      managerReview: null,
      hasPhotos: true,
      guidance: null,
    });
    expect(JSON.stringify(result.data)).not.toMatch(
      /\b(VINEYARD|APPROVED|CABINET|VISIBLE)\b/,
    );
  });

  it('uses the same neutral photo result for inaccessible and unknown certificates', async () => {
    const getDiagnostics = vi.fn().mockResolvedValue({
      error: 'NOT_FOUND_OR_FORBIDDEN',
    });
    const tools = createToolSet({ photos: { getDiagnostics } });
    const result = await findTool(tools, 'get_photo_diagnostics').execute(context, {
      certificateNumber: 'LZ-UNKNOWN',
    });

    expect(result.data).toEqual({ available: false });
  });
});
