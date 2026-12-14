import { Test } from '@nestjs/testing';
import { APP_ENV } from '../config/env.js';
import { PolicyService } from '../policy/policy.service.js';
import { CertificatesRepository } from './certificates.repository.js';
import { CertificatesService } from './certificates.service.js';

describe('CertificatesService', () => {
  let service: CertificatesService;
  const findByCode = vi.fn();
  const findAccessibleByProfile = vi.fn();
  const fixedNow = '2026-12-14T12:00:00+03:00';
  const certificate = {
    id: 'C4',
    code: 'LZ-26-7304',
    recipientName: 'Илья Миронов',
    recipientNameMode: 'NAMED' as const,
    activatedAt: new Date('2026-12-02T07:00:00.000Z'),
    orderItem: {
      type: 'GIFT' as const,
      order: { id: 'ORD-4104', buyerId: 'U1' },
    },
    ownerships: [
      {
        profileId: 'U2',
        fromAt: new Date('2026-12-02T07:00:00.000Z'),
        untilAt: null,
      },
    ],
    nameplate: {
      manufacturedAt: new Date('2026-12-04T07:00:00.000Z'),
      installedAt: new Date('2026-12-05T07:00:00.000Z'),
    },
    vineAssignments: [],
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        CertificatesService,
        PolicyService,
        {
          provide: APP_ENV,
          useValue: { FIXED_NOW: fixedNow },
        },
        {
          provide: CertificatesRepository,
          useValue: { findByCode, findAccessibleByProfile },
        },
      ],
    }).compile();
    service = module.get(CertificatesService);
  });

  it('returns the same response for a foreign and a missing certificate', async () => {
    findByCode.mockResolvedValueOnce(certificate);
    const foreign = await service.getByCode(
      { profileId: 'U3', role: 'CLIENT' },
      'LZ-26-7304',
    );

    findByCode.mockResolvedValueOnce(null);
    const missing = await service.getByCode(
      { profileId: 'U3', role: 'CLIENT' },
      'LZ-26-9999',
    );

    expect(foreign).toEqual({ error: 'NOT_FOUND_OR_FORBIDDEN' });
    expect(missing).toEqual(foreign);
  });

  it('does not disclose gift details to its buyer after activation', async () => {
    findByCode.mockResolvedValue(certificate);

    await expect(
      service.getByCode(
        { profileId: 'U1', role: 'CLIENT' },
        'LZ-26-7304',
      ),
    ).resolves.toEqual({
      code: 'LZ-26-7304',
      status: 'ACTIVE',
    });
  });

  it('returns nameplate state to the current owner without exposing contacts', async () => {
    findByCode.mockResolvedValue(certificate);

    await expect(
      service.getByCode(
        { profileId: 'U2', role: 'CLIENT' },
        'LZ-26-7304',
      ),
    ).resolves.toEqual({
      code: 'LZ-26-7304',
      status: 'ACTIVE',
      recipientName: 'Илья Миронов',
      recipientNameMode: 'NAMED',
      nameplateStage: 'INSTALLED',
      editable: false,
      reason: 'PLATE_MADE',
    });
  });

  it('uses the current ownership interval when listing certificates', async () => {
    findAccessibleByProfile.mockResolvedValue([
      {
        ...certificate,
        orderItem: {
          ...certificate.orderItem,
          order: { id: 'ORD-4114', buyerId: 'U10' },
        },
        ownerships: [
          {
            profileId: 'U10',
            fromAt: new Date('2026-12-02T07:00:00.000Z'),
            untilAt: new Date('2026-12-10T07:00:00.000Z'),
          },
          {
            profileId: 'U7',
            fromAt: new Date('2026-12-10T07:00:00.000Z'),
            untilAt: null,
          },
        ],
      },
    ]);

    await expect(
      service.listForProfile({
        profileId: 'U10',
        role: 'CLIENT',
      }),
    ).resolves.toEqual([
      {
        code: 'LZ-26-7304',
        role: 'BUYER',
        activated: true,
        label: { code: 'LZ-26-7304', orderId: 'ORD-4114' },
      },
    ]);
  });
});
