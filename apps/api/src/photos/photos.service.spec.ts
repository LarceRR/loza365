import { PhotosService } from './photos.service.js';
import { PhotosRepository } from './photos.repository.js';
import { PolicyService } from '../policy/policy.service.js';
import { HandoffService } from '../handoff/handoff.service.js';

describe('PhotosService', () => {
  const input = {
    profileId: 'U1',
    conversationId: 'CHAT-1',
    certificateNumber: 'LZ-TEST-1',
  };
  const environment = { FIXED_NOW: '2026-12-14T12:00:00+03:00' };

  it.each([
    [true, 'Telegram-бот подключён к вашему аккаунту.'],
    [false, 'Telegram-бот не подключён к вашему аккаунту.'],
  ])('reports Telegram connection state without requiring a certificate', async (connected, statusLabel) => {
    const repository = {
      isTelegramConnected: vi.fn().mockResolvedValue(connected),
    };
    const service = new PhotosService(
      repository as unknown as PhotosRepository,
      {} as PolicyService,
      {} as HandoffService,
      environment as never,
    );

    await expect(service.getTelegramConnectionStatus('U1')).resolves.toEqual({
      connected,
      statusLabel,
    });
    expect(repository.isTelegramConnected).toHaveBeenCalledWith('U1');
    expect(repository.isTelegramConnected).toHaveBeenCalledOnce();
  });

  it('does not query photo or delivery records for a customer without current ownership', async () => {
    const repository = {
      findCertificateForAccess: vi.fn().mockResolvedValue({
        id: 'C1',
        ownerships: [],
      }),
      findAssignmentsWithPhotos: vi.fn(),
      isTelegramConnected: vi.fn(),
    };
    const policy = { canViewPhotos: vi.fn().mockReturnValue({ allowed: false }) };
    const handoff = { requestFromAssistant: vi.fn() };
    const service = new PhotosService(
      repository as unknown as PhotosRepository,
      policy as unknown as PolicyService,
      handoff as unknown as HandoffService,
      environment as never,
    );

    const result = await service.getDiagnostics(input);

    expect(result).toEqual({ error: 'NOT_FOUND_OR_FORBIDDEN' });
    expect(repository.findAssignmentsWithPhotos).not.toHaveBeenCalled();
    expect(repository.isTelegramConnected).not.toHaveBeenCalled();
    expect(handoff.requestFromAssistant).not.toHaveBeenCalled();
  });

  it('checks every current photo and creates a ticket for an unknown delivery status', async () => {
    const capturedAt = new Date('2026-12-12T10:00:00.000Z');
    const repository = {
      findCertificateForAccess: vi.fn().mockResolvedValue({
        id: 'C1',
        ownerships: [{
          profileId: 'U1',
          fromAt: new Date('2026-12-01T00:00:00.000Z'),
          untilAt: null,
        }],
      }),
      findAssignmentsWithPhotos: vi.fn().mockResolvedValue([{
        id: 'A1',
        fromAt: new Date('2026-12-01T00:00:00.000Z'),
        untilAt: null,
        vine: { variety: 'Мерло', plot: 'А', row: 1, bush: 2 },
        photos: [
          {
            id: 'P1',
            stage: 'VINEYARD',
            capturedAt,
            reviewStatus: 'APPROVED',
            scheduledPublicationAt: null,
            deliveries: [{
              channel: 'TELEGRAM',
              status: 'UNKNOWN',
              reason: 'PROVIDER_TIMEOUT',
              nextAttemptAt: null,
              revokedAt: null,
              attempts: [{ result: 'UNKNOWN', errorCode: 'PROVIDER_TIMEOUT', at: capturedAt }],
            }],
          },
          {
            id: 'P2',
            stage: 'INSTALLATION',
            capturedAt,
            reviewStatus: 'PENDING',
            scheduledPublicationAt: null,
            deliveries: [{
              channel: 'CABINET',
              status: 'PENDING',
              reason: null,
              nextAttemptAt: null,
              revokedAt: null,
              attempts: [],
            }],
          },
        ],
      }]),
      isTelegramConnected: vi.fn().mockResolvedValue(false),
    };
    const policy = { canViewPhotos: vi.fn().mockReturnValue({ allowed: true }) };
    const handoff = {
      requestFromAssistant: vi.fn().mockResolvedValue({
        created: true,
        ticketNumber: 53,
        status: 'OPEN',
        assigned: false,
      }),
    };
    const service = new PhotosService(
      repository as unknown as PhotosRepository,
      policy as unknown as PolicyService,
      handoff as unknown as HandoffService,
      environment as never,
    );

    const result = await service.getDiagnostics(input);

    expect(repository.findAssignmentsWithPhotos).toHaveBeenCalledWith('C1', 'U1');
    expect(result).toMatchObject({
      certificateNumber: 'LZ-TEST-1',
      photos: [{}, {}],
      handoff: { created: true, ticketNumber: 53 },
      guidance: 'Данные требуют проверки менеджером. Обращение сохранено.',
    });
    expect(handoff.requestFromAssistant).toHaveBeenCalledWith(expect.objectContaining({
      profileId: 'U1',
      conversationId: 'CHAT-1',
      summary: 'Сбой отправки фото в Telegram',
      priority: 'URGENT',
    }));
  });
  it('does not expose an expired retry time and escalates the stale delivery', async () => {
    const expiredAt = new Date('2026-12-14T08:30:00.000Z');
    const repository = {
      findCertificateForAccess: vi.fn().mockResolvedValue({
        id: 'C1',
        ownerships: [{
          profileId: 'U1',
          fromAt: new Date('2026-12-01T00:00:00.000Z'),
          untilAt: null,
        }],
      }),
      findAssignmentsWithPhotos: vi.fn().mockResolvedValue([{
        id: 'A1',
        fromAt: new Date('2026-12-01T00:00:00.000Z'),
        untilAt: null,
        vine: { variety: 'Мерло', plot: 'А', row: 1, bush: 2 },
        photos: [{
          id: 'P1',
          stage: 'VINEYARD',
          capturedAt: expiredAt,
          reviewStatus: 'APPROVED',
          scheduledPublicationAt: null,
          deliveries: [{
            channel: 'TELEGRAM',
            status: 'FAILED',
            reason: 'TEMPORARY_ERROR',
            nextAttemptAt: expiredAt,
            revokedAt: null,
            attempts: [{ result: 'FAILED', errorCode: 'TEMPORARY_ERROR', at: expiredAt }],
          }],
        }],
      }]),
      isTelegramConnected: vi.fn().mockResolvedValue(true),
    };
    const policy = { canViewPhotos: vi.fn().mockReturnValue({ allowed: true }) };
    const handoff = {
      requestFromAssistant: vi.fn().mockResolvedValue({
        created: true,
        ticketNumber: 54,
        status: 'OPEN',
        assigned: false,
      }),
    };
    const service = new PhotosService(
      repository as unknown as PhotosRepository,
      policy as unknown as PolicyService,
      handoff as unknown as HandoffService,
      environment as never,
    );

    const result = await service.getDiagnostics(input);

    expect(result).toMatchObject({
      photos: [{ deliveries: [{
        description: 'Срок повтора прошёл, статус отправки не обновился.',
        nextAttemptAt: null,
        nextAttemptAtMoscow: null,
      }] }],
      handoff: { created: true, ticketNumber: 54 },
    });
    expect(handoff.requestFromAssistant).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Срок повторной отправки фото истёк',
    }));
  });
  it('does not present a previous vine photo as current after the certificate was reassigned', async () => {
    const capturedAt = new Date('2026-11-20T10:00:00.000Z');
    const repository = {
      findCertificateForAccess: vi.fn().mockResolvedValue({
        id: 'C1',
        ownerships: [{
          profileId: 'U1',
          fromAt: new Date('2026-11-01T00:00:00.000Z'),
          untilAt: null,
        }],
      }),
      findAssignmentsWithPhotos: vi.fn().mockResolvedValue([
        {
          id: 'CURRENT',
          fromAt: new Date('2026-12-01T00:00:00.000Z'),
          untilAt: null,
          vine: { variety: 'Мерло', plot: 'Б', row: 3, bush: 8 },
          photos: [],
        },
        {
          id: 'PREVIOUS',
          fromAt: new Date('2026-10-01T00:00:00.000Z'),
          untilAt: new Date('2026-12-01T00:00:00.000Z'),
          vine: { variety: 'Пино Нуар', plot: 'А', row: 1, bush: 2 },
          photos: [{
            id: 'OLD-PHOTO',
            stage: 'VINEYARD',
            capturedAt,
            reviewStatus: 'APPROVED',
            scheduledPublicationAt: null,
            deliveries: [{
              channel: 'CABINET',
              status: 'VISIBLE',
              reason: null,
              nextAttemptAt: null,
              revokedAt: null,
              attempts: [],
            }],
          }],
        },
      ]),
      isTelegramConnected: vi.fn().mockResolvedValue(false),
    };
    const policy = { canViewPhotos: vi.fn().mockReturnValue({ allowed: true }) };
    const handoff = {
      requestFromAssistant: vi.fn().mockResolvedValue({
        created: true,
        ticketNumber: 55,
        status: 'OPEN',
        assigned: false,
      }),
    };
    const service = new PhotosService(
      repository as unknown as PhotosRepository,
      policy as unknown as PolicyService,
      handoff as unknown as HandoffService,
      environment as never,
    );

    const result = await service.getDiagnostics(input);

    expect(result).toMatchObject({
      currentVine: { variety: 'Мерло', plot: 'Б', row: 3, bush: 8 },
      photos: [],
      historicalPhotosNotShown: true,
      handoff: { created: true, ticketNumber: 55 },
    });
    expect(handoff.requestFromAssistant).toHaveBeenCalledWith(expect.objectContaining({
      summary: 'Фото относится к прежней лозе',
    }));
  });

});
