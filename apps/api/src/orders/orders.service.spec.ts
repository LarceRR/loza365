import { Test } from '@nestjs/testing';
import { PolicyService } from '../policy/policy.service.js';
import { OrdersRepository } from './orders.repository.js';
import { OrdersService } from './orders.service.js';

describe('OrdersService', () => {
  let service: OrdersService;
  const findById = vi.fn();
  const findByCertificateCode = vi.fn();

  beforeEach(async () => {
    vi.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        OrdersService,
        PolicyService,
        {
          provide: OrdersRepository,
          useValue: { findById, findByCertificateCode },
        },
      ],
    }).compile();
    service = module.get(OrdersService);
  });

  it('returns the same response for a foreign and a missing order id', async () => {
    findById.mockResolvedValueOnce({
      id: 'ORD-4101',
      buyerId: 'U2',
      status: 'COMPLETED',
      paymentStatus: 'PAID',
      items: [],
    });
    const foreign = await service.getStatus(
      { profileId: 'U1', role: 'CLIENT' },
      { orderNumber: 'ORD-4101' },
    );

    findById.mockResolvedValueOnce(null);
    const missing = await service.getStatus(
      { profileId: 'U1', role: 'CLIENT' },
      { orderNumber: 'ORD-404' },
    );

    expect(foreign).toEqual({ error: 'NOT_FOUND_OR_FORBIDDEN' });
    expect(missing).toEqual(foreign);
  });

  it('requires exactly one order lookup value', async () => {
    const profile = {
      profileId: 'U1',
      role: 'CLIENT' as const,
    };
    await expect(service.getStatus(profile, {})).resolves.toEqual({
      error: 'NOT_FOUND_OR_FORBIDDEN',
    });
    await expect(
      service.getStatus(profile, {
        orderNumber: 'ORD-4101',
        certificateNumber: 'LZ-26-7301',
      }),
    ).resolves.toEqual({ error: 'NOT_FOUND_OR_FORBIDDEN' });
    expect(findById).not.toHaveBeenCalled();
    expect(findByCertificateCode).not.toHaveBeenCalled();
  });

  it('returns all order positions without exposing delivery addresses', async () => {
    findById.mockResolvedValue({
      id: 'ORD-4113',
      buyerId: 'U1',
      status: 'ISSUED',
      paymentStatus: 'PAID',
      deliveryEmail: 'private@example.test',
      items: [
        {
          type: 'GIFT',
          certificate: {
            code: 'LZ-26-7313',
            activatedAt: new Date('2026-12-02T07:00:00.000Z'),
          },
        },
        {
          type: 'GIFT',
          certificate: { code: 'LZ-26-7314', activatedAt: null },
        },
        { type: 'GIFT', certificate: null },
      ],
    });

    await expect(
      service.getStatus(
        { profileId: 'U1', role: 'CLIENT' },
        { orderNumber: 'ORD-4113' },
      ),
    ).resolves.toEqual({
      orderId: 'ORD-4113',
      status: 'ISSUED',
      paymentStatus: 'PAID',
      items: [
        { certificateCode: 'LZ-26-7313', type: 'GIFT', activated: true },
        { certificateCode: 'LZ-26-7314', type: 'GIFT', activated: false },
        { certificateCode: null, type: 'GIFT', activated: false },
      ],
    });
  });
});
