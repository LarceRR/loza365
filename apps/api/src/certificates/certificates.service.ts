import { Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import { PolicyService, currentOwnerId } from '../policy/policy.service.js';
import { CertificatesRepository } from './certificates.repository.js';

export const CERTIFICATE_NOT_FOUND_OR_FORBIDDEN =
  'NOT_FOUND_OR_FORBIDDEN' as const;

@Injectable()
export class CertificatesService {
  constructor(
    private readonly certificates: CertificatesRepository,
    private readonly policy: PolicyService,
    @Inject(APP_ENV) private readonly environment: AppEnvironment,
  ) {}

  async listForProfile(profile: Pick<AuthenticatedUser, 'profileId' | 'role'>) {
    if (profile.role !== 'CLIENT') return [];
    const now = new Date(this.environment.FIXED_NOW);
    const records = await this.certificates.findAccessibleByProfile(
      profile.profileId,
    );

    return records.flatMap((certificate) => {
      const access = this.policy.canViewCertificate(profile, certificate, now);
      if (!access.allowed) return [];

      const ownerId = currentOwnerId(certificate, now);
      const vineAssignment = certificate.vineAssignments.find(
        ({ fromAt, untilAt }) =>
          fromAt <= now && (untilAt === null || untilAt > now),
      );

      return [
        {
          code: certificate.code,
          role:
            ownerId === profile.profileId
              ? ('OWNER' as const)
              : ('BUYER' as const),
          activated: certificate.activatedAt !== null,
          label: {
            code: certificate.code,
            orderId: certificate.orderItem.order.id,
            ...(access.scope !== 'ACTIVATION_ONLY' &&
            certificate.recipientName !== null
              ? { name: certificate.recipientName }
              : {}),
            ...(access.scope !== 'ACTIVATION_ONLY' && vineAssignment
              ? {
                  plot: vineAssignment.vine.plot,
                  row: vineAssignment.vine.row,
                  bush: vineAssignment.vine.bush,
                }
              : {}),
          },
        },
      ];
    });
  }

  async findForNameChange(
    profile: Pick<AuthenticatedUser, 'profileId' | 'role'>,
    code: string,
  ) {
    const certificate = await this.certificates.findByCode(code);
    if (!certificate) return null;
    const access = this.policy.canViewCertificate(
      profile,
      certificate,
      new Date(this.environment.FIXED_NOW),
    );
    return access.allowed ? certificate : null;
  }

  async getByCode(
    profile: Pick<AuthenticatedUser, 'profileId' | 'role'>,
    code: string,
  ) {
    const certificate = await this.certificates.findByCode(code);
    if (!certificate) {
      return { error: CERTIFICATE_NOT_FOUND_OR_FORBIDDEN } as const;
    }

    const now = new Date(this.environment.FIXED_NOW);
    const access = this.policy.canViewCertificate(profile, certificate, now);
    if (!access.allowed) {
      return { error: CERTIFICATE_NOT_FOUND_OR_FORBIDDEN } as const;
    }
    if (access.scope === 'ACTIVATION_ONLY') {
      return {
        code: certificate.code,
        status: 'ACTIVE',
      } as const;
    }

    const ownerId = currentOwnerId(certificate, now);
    const isGiftBuyer =
      certificate.orderItem.type === 'GIFT' &&
      certificate.orderItem.order.buyerId === profile.profileId;
    const edit =
      ownerId === profile.profileId
        ? this.policy.canEditCertificateName(profile, certificate, now)
        : isGiftBuyer
          ? this.policy.canEditGiftRecipientName(profile, certificate)
          : { allowed: false as const, reason: 'NOT_YOURS' as const };
    const nameplateStage = !certificate.nameplate?.manufacturedAt
      ? 'NOT_MADE'
      : certificate.nameplate.installedAt
        ? 'INSTALLED'
        : 'MADE';

    return {
      code: certificate.code,
      status: certificate.activatedAt === null ? 'NOT_ACTIVATED' : 'ACTIVE',
      recipientName: certificate.recipientName,
      recipientNameMode: certificate.recipientNameMode,
      nameplateStage,
      editable: edit.allowed,
      reason: edit.allowed ? null : edit.reason,
    } as const;
  }
}
