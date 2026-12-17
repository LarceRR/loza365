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
} = {}) {
  const assistantTools = new AssistantTools(
    {} as KnowledgeService,
    (overrides.certificates ?? {}) as unknown as CertificatesService,
    (overrides.orders ?? {}) as unknown as OrdersService,
    {} as ChangeRequestsService,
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
    expect(serialized).not.toMatch(/\\bBUYER\\b|\\bOWNER\\b/);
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
      /\\b(ACTIVE|NAMED|MADE|PLATE_MADE)\\b/,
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
      /\\b(COMPLETED|PAID|GIFT)\\b/,
    );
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
      /\\b(VINEYARD|APPROVED|CABINET|VISIBLE)\\b/,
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
