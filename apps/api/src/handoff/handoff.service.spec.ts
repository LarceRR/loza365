import { HandoffRepository } from './handoff.repository.js';
import { HandoffService } from './handoff.service.js';

describe('HandoffService', () => {
  it('treats a reused active ticket as a successful handoff', async () => {
    const repository = {
      createOrFindClientTicket: vi.fn().mockResolvedValue({
        created: false,
        ticket: {
          id: 'R51',
          number: 51,
          status: 'IN_PROGRESS',
          priority: 'URGENT',
          assignedTo: 'U8',
        },
        message: {
          id: 'SYSTEM-MESSAGE-51',
          sequence: '12',
          role: 'SYSTEM',
          text: 'Ваш вопрос передан менеджеру.',
          sentAt: new Date('2026-12-17T09:00:00.000Z'),
          meta: { type: 'HANDOFF_CREATED', ticketNumber: 51 },
        },
      }),
    };
    const service = new HandoffService(repository as unknown as HandoffRepository);

    await expect(service.requestFromAssistant({
      profileId: 'U6',
      conversationId: 'CHAT-51',
      summary: 'Сбой отправки фото в Telegram',
      facts: ['D16: причина не установлена'],
      openQuestion: 'Уточнить причину и возможность повтора.',
      priority: 'URGENT',
    })).resolves.toEqual({
      created: true,
      reused: true,
      ticketNumber: 51,
      status: 'IN_PROGRESS',
      assigned: true,
      message: {
        id: 'SYSTEM-MESSAGE-51',
        sequence: '12',
        role: 'SYSTEM',
        text: 'Ваш вопрос передан менеджеру.',
        sentAt: new Date('2026-12-17T09:00:00.000Z'),
        meta: { type: 'HANDOFF_CREATED', ticketNumber: 51 },
      },
    });
  });

  it('never reports a handoff when ticket persistence fails', async () => {
    const repository = {
      createOrFindClientTicket: vi.fn().mockRejectedValue(new Error('database unavailable')),
    };
    const service = new HandoffService(repository as unknown as HandoffRepository);

    await expect(service.requestFromAssistant({
      profileId: 'U1',
      conversationId: 'CHAT-1',
      summary: 'Проблема доставки',
      facts: ['Статус доставки неизвестен'],
      openQuestion: 'Проверить отправку.',
    })).resolves.toEqual({
      created: false,
      error: 'HANDOFF_UNAVAILABLE',
    });
  });
});
