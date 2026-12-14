import { PolicyService } from './policy.service.js';

describe('PolicyService', () => {
  const policy = new PolicyService();
  const now = new Date('2026-12-14T09:00:00.000Z');
  const buyer = { profileId: 'U1', role: 'CLIENT' as const };
  const owner = { profileId: 'U2', role: 'CLIENT' as const };
  const manager = { profileId: 'U8', role: 'MANAGER' as const };
  const certificate = {
    activatedAt: new Date('2026-12-02T07:00:00.000Z'),
    recipientName: 'Илья Миронов',
    recipientNameMode: 'NAMED' as const,
    orderItem: {
      type: 'GIFT' as const,
      order: { buyerId: 'U1' },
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
    },
  };

  it('lets only a buyer view their order', () => {
    expect(policy.canViewOrder(buyer, { buyerId: 'U1' })).toEqual({
      allowed: true,
    });
    expect(policy.canViewOrder(owner, { buyerId: 'U1' })).toEqual({
      allowed: false,
      reason: 'NOT_YOURS',
    });
    expect(policy.canViewOrder(manager, { buyerId: 'U1' })).toEqual({
      allowed: false,
      reason: 'NOT_YOURS',
    });
  });

  it('limits an activated gift buyer to activation status', () => {
    expect(policy.canViewCertificate(buyer, certificate, now)).toEqual({
      allowed: true,
      scope: 'ACTIVATION_ONLY',
    });
    expect(policy.canViewCertificate(owner, certificate, now)).toEqual({
      allowed: true,
    });
    expect(
      policy.canViewCertificate(
        { profileId: 'U3', role: 'CLIENT' },
        certificate,
        now,
      ),
    ).toEqual({ allowed: false, reason: 'NOT_YOURS' });
  });

  it('uses ownership intervals and does not retain access for former owners', () => {
    const transferred = {
      ...certificate,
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
      orderItem: {
        ...certificate.orderItem,
        order: { buyerId: 'U10' },
      },
    };

    expect(
      policy.canViewCertificate(
        { profileId: 'U10', role: 'CLIENT' },
        transferred,
        now,
      ),
    ).toEqual({ allowed: true, scope: 'ACTIVATION_ONLY' });
    expect(
      policy.canViewPhotos(
        { profileId: 'U10', role: 'CLIENT' },
        transferred,
        now,
      ),
    ).toEqual({ allowed: false, reason: 'NOT_YOURS' });
    expect(
      policy.canViewPhotos(
        { profileId: 'U7', role: 'CLIENT' },
        transferred,
        now,
      ),
    ).toEqual({ allowed: true });
  });

  it('allows a gift buyer to edit a named gift only before activation', () => {
    const unactivated = {
      ...certificate,
      activatedAt: null,
      nameplate: null,
    };
    expect(policy.canEditGiftRecipientName(buyer, unactivated)).toEqual({
      allowed: true,
    });
    expect(policy.canEditGiftRecipientName(buyer, certificate)).toEqual({
      allowed: false,
      reason: 'ALREADY_ACTIVATED',
    });
    expect(
      policy.canEditGiftRecipientName(owner, {
        ...unactivated,
        orderItem: {
          ...unactivated.orderItem,
          type: 'GIFT',
          order: { buyerId: 'U1' },
        },
      }),
    ).toEqual({ allowed: false, reason: 'NOT_YOURS' });
  });

  it('does not edit an activation-time name before the recipient sets it', () => {
    expect(
      policy.canEditGiftRecipientName(buyer, {
        ...certificate,
        activatedAt: null,
        recipientName: null,
        recipientNameMode: 'AT_ACTIVATION',
        nameplate: null,
      }),
    ).toEqual({ allowed: false, reason: 'NAME_NOT_SET' });
  });

  it('allows the current owner to edit an activated name only before manufacture', () => {
    expect(policy.canEditCertificateName(owner, certificate, now)).toEqual({
      allowed: false,
      reason: 'PLATE_MADE',
    });
    expect(
      policy.canEditCertificateName(
        owner,
        { ...certificate, nameplate: null },
        now,
      ),
    ).toEqual({ allowed: true });
    expect(
      policy.canEditCertificateName(
        buyer,
        { ...certificate, nameplate: null },
        now,
      ),
    ).toEqual({ allowed: false, reason: 'NOT_YOURS' });
  });

  it('allows a client to edit only their own profile name', () => {
    expect(policy.canEditProfileName(buyer, 'U1')).toEqual({ allowed: true });
    expect(policy.canEditProfileName(buyer, 'U2')).toEqual({
      allowed: false,
      reason: 'NOT_YOURS',
    });
    expect(policy.canEditProfileName(manager, 'U8')).toEqual({
      allowed: false,
      reason: 'NOT_YOURS',
    });
  });
});
