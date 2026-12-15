import { Injectable } from '@nestjs/common';
import type { OrderItemType, RecipientNameMode } from '@prisma/client';
import type { UserRole } from '../auth/auth.types.js';

export type PolicyReason =
  | 'NOT_YOURS'
  | 'ALREADY_ACTIVATED'
  | 'NOT_ACTIVATED'
  | 'NAME_NOT_SET'
  | 'PLATE_MADE'
  | 'DISPUTE';

export type PolicyDecision =
  | { allowed: true; scope?: 'FULL' | 'ACTIVATION_ONLY' }
  | { allowed: false; reason: PolicyReason };

export interface PolicyProfile {
  profileId: string;
  role: UserRole;
}

export interface PolicyOrder {
  buyerId: string;
}

export interface PolicyOwnership {
  profileId: string;
  fromAt: Date;
  untilAt: Date | null;
}

export interface PolicyCertificate {
  activatedAt: Date | null;
  recipientName: string | null;
  recipientNameMode: RecipientNameMode;
  orderItem: {
    type: OrderItemType;
    order: PolicyOrder;
  };
  ownerships: PolicyOwnership[];
  nameplate: { manufacturedAt: Date | null } | null;
}

export function currentOwnerId(
  certificate: Pick<PolicyCertificate, 'ownerships'>,
  now: Date,
): string | null {
  return (
    certificate.ownerships.find(
      ({ fromAt, untilAt }) =>
        fromAt <= now && (untilAt === null || untilAt > now),
    )?.profileId ?? null
  );
}

const allowed: PolicyDecision = { allowed: true };
const notYours: PolicyDecision = { allowed: false, reason: 'NOT_YOURS' };

@Injectable()
export class PolicyService {
  canViewOrder(profile: PolicyProfile, order: PolicyOrder): PolicyDecision {
    return profile.role === 'CLIENT' && order.buyerId === profile.profileId
      ? allowed
      : notYours;
  }

  canViewCertificate(
    profile: PolicyProfile,
    certificate: PolicyCertificate,
    now: Date,
  ): PolicyDecision {
    if (profile.role !== 'CLIENT') return notYours;
    if (currentOwnerId(certificate, now) === profile.profileId) return allowed;
    if (certificate.orderItem.order.buyerId !== profile.profileId)
      return notYours;
    if (certificate.orderItem.type === 'SELF') return allowed;

    return certificate.activatedAt === null
      ? allowed
      : { allowed: true, scope: 'ACTIVATION_ONLY' };
  }

  canViewPhotos(
    profile: PolicyProfile,
    certificate: Pick<PolicyCertificate, 'ownerships'>,
    now: Date,
  ): PolicyDecision {
    if (
      profile.role === 'CLIENT' &&
      currentOwnerId(certificate, now) === profile.profileId
    ) {
      return allowed;
    }

    return notYours;
  }

  canEditProfileName(
    profile: PolicyProfile,
    targetProfileId: string,
  ): PolicyDecision {
    return profile.role === 'CLIENT' && profile.profileId === targetProfileId
      ? allowed
      : notYours;
  }

  canEditCertificateName(
    profile: PolicyProfile,
    certificate: PolicyCertificate,
    now: Date,
  ): PolicyDecision {
    if (
      profile.role !== 'CLIENT' ||
      currentOwnerId(certificate, now) !== profile.profileId
    ) {
      return notYours;
    }
    if (certificate.activatedAt === null) {
      return { allowed: false, reason: 'NOT_ACTIVATED' };
    }
    if (certificate.nameplate?.manufacturedAt) {
      return { allowed: false, reason: 'PLATE_MADE' };
    }

    return allowed;
  }

  canEditGiftRecipientName(
    profile: PolicyProfile,
    certificate: PolicyCertificate,
  ): PolicyDecision {
    if (
      profile.role !== 'CLIENT' ||
      profile.profileId !== certificate.orderItem.order.buyerId ||
      certificate.orderItem.type !== 'GIFT'
    ) {
      return notYours;
    }
    if (certificate.activatedAt !== null) {
      return { allowed: false, reason: 'ALREADY_ACTIVATED' };
    }
    if (certificate.nameplate?.manufacturedAt) {
      return { allowed: false, reason: 'PLATE_MADE' };
    }
    if (
      certificate.recipientNameMode === 'AT_ACTIVATION' ||
      certificate.recipientName === null
    ) {
      return { allowed: false, reason: 'NAME_NOT_SET' };
    }

    return allowed;
  }
}
