import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { PendingAction, PendingActionStatus, Prisma } from '@prisma/client';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { AssistantToolContext } from '../assistant/assistant.types.js';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import { AuditService } from '../audit/audit.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { PolicyService } from '../policy/policy.service.js';
import { ChangeRequestsRepository } from './change-requests.repository.js';
import { ChangeProposalService } from './change-proposal.service.js';

export { normalizePersonName } from './change-proposal.service.js';

export interface ChangeResult {
  changed: string[];
  pending: string[];
  jobId: string | null;
}

type ConfirmOutcome =
  | { kind: 'success'; result: ChangeResult; action: PendingAction; alreadyConfirmed: boolean }
  | { kind: 'not-found' }
  | { kind: 'conflict'; message: string }
  | { kind: 'expired'; message: string }
  | { kind: 'forbidden'; message: string };

@Injectable()
export class ChangeRequestsService {
  constructor(
    private readonly repository: ChangeRequestsRepository,
    private readonly profiles: ProfilesService,
    private readonly certificates: CertificatesService,
    private readonly policy: PolicyService,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
    @Inject(APP_ENV) private readonly environment: AppEnvironment,
  ) {}

@Injectable()
export class ChangeRequestsService {
  constructor(
    private readonly proposals: ChangeProposalService,
    private readonly repository: ChangeRequestsRepository,
    private readonly policy: PolicyService,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
    @Inject(APP_ENV) private readonly environment: AppEnvironment,
  ) {}

  proposeProfileNameChange(context: AssistantToolContext, rawName: string) {
    return this.proposals.proposeProfileNameChange(context, rawName);
  }

  proposeCertificateNameChange(context: AssistantToolContext, certificateNumber: string, rawName: string) {
    return this.proposals.proposeCertificateNameChange(context, certificateNumber, rawName);
  }

  proposeGiftRecipientNameChange(context: AssistantToolContext, certificateNumber: string, rawName: string) {
    return this.proposals.proposeGiftRecipientNameChange(context, certificateNumber, rawName);
  }

  async confirm(user: AuthenticatedUser, actionId: string): Promise<ChangeResult> {
    const outcome = await this.repository.transaction(async (tx): Promise<ConfirmOutcome> => {
      const action = await this.repository.lockPendingAction(tx, actionId, user.profileId);
      if (!action) return { kind: 'not-found' };

      if (action.status === 'CONFIRMED' && action.result) {
        return {
          kind: 'success',
          result: action.result as unknown as ChangeResult,
          action,
          alreadyConfirmed: true,
        };
      }
      if (action.status !== 'PENDING') {
        return { kind: 'conflict', message: 'Это предложение уже нельзя подтвердить. Создайте новый запрос.' };
      }

      if (action.expiresAt.getTime() <= Date.now()) {
        await this.failPendingAction(
          tx,
          action,
          user.profileId,
          'EXPIRED',
          'Срок подтверждения истёк. Изменения не внесены. Создайте запрос заново.',
        );
        return { kind: 'expired', message: 'Срок подтверждения истёк. Изменения не внесены.' };
      }

      const now = new Date(this.environment.FIXED_NOW);
      let currentValue: string | null | undefined;
      let currentVersion: number | undefined;
      let allowed = false;
      let certificateCode: string | undefined;

      if (action.entity === 'PROFILE' && action.field === 'PROFILE_FULL_NAME') {
        const profile = await this.repository.lockProfile(tx, action.entityId);
        if (profile) {
          currentValue = profile.fullName;
          currentVersion = profile.revision;
          allowed = profile.role === 'CLIENT' &&
            this.policy.canEditProfileName(user, profile.id).allowed;
        }
      } else if (action.entity === 'CERTIFICATE') {
        const certificate = await this.repository.lockCertificate(tx, action.entityId);
        if (certificate) {
          currentValue = certificate.recipientName;
          currentVersion = certificate.revision;
          certificateCode = certificate.code;
          if (action.field === 'GIFT_RECIPIENT_NAME') {
            allowed = this.policy.canEditGiftRecipientName(user, certificate).allowed;
          } else if (action.field === 'CERTIFICATE_RECIPIENT_NAME') {
            allowed = this.policy.canEditCertificateName(user, certificate, now).allowed;
          }
        }
      }

      if (!allowed) {
        await this.failPendingAction(
          tx,
          action,
          user.profileId,
          'FAILED',
          'Право на это изменение больше не действует. Ничего не изменено.',
        );
        return { kind: 'forbidden', message: 'Право на изменение больше не действует. Ничего не изменено.' };
      }

      if (
        currentVersion !== action.expectedVersion ||
        currentValue !== action.oldValue ||
        normalizePersonName(action.newValue) !== action.newValue
      ) {
        await this.failPendingAction(
          tx,
          action,
          user.profileId,
          'FAILED',
          'Данные изменились после предложения. Ничего не изменено; создайте запрос заново.',
        );
        return { kind: 'conflict', message: 'Данные изменились после предложения. Ничего не изменено; создайте запрос заново.' };
      }

      const update = action.entity === 'PROFILE'
        ? await this.repository.updateProfileName(tx, {
            id: action.entityId,
            revision: action.expectedVersion,
            oldValue: action.oldValue ?? '',
            newValue: action.newValue,
          })
        : await this.repository.updateCertificateName(tx, {
            id: action.entityId,
            revision: action.expectedVersion,
            oldValue: action.oldValue,
            newValue: action.newValue,
          });

      if (update.count !== 1) {
        await this.failPendingAction(
          tx,
          action,
          user.profileId,
          'FAILED',
          'Данные успели измениться. Ничего не изменено; создайте запрос заново.',
        );
        return { kind: 'conflict', message: 'Данные успели измениться. Ничего не изменено; создайте запрос заново.' };
      }

      const job = action.entity === 'CERTIFICATE'
        ? await this.jobs.enqueueCertificatePdf(tx, {
            pendingActionId: action.id,
            certificateId: action.entityId,
            certificateCode: certificateCode ?? 'unknown',
          })
        : null;
      const label = action.field === 'PROFILE_FULL_NAME'
        ? 'ФИО профиля'
        : action.field === 'GIFT_RECIPIENT_NAME'
          ? 'Имя получателя подарка'
          : 'Имя в сертификате';
      const result: ChangeResult = {
        changed: [label + ' изменено на «' + action.newValue + '».'],
        pending: job ? ['Задача на перевыпуск PDF сертификата поставлена в очередь.'] : [],
        jobId: job?.id ?? null,
      };

      await this.repository.updateAction(tx, action.id, {
        status: 'CONFIRMED',
        confirmedAt: new Date(),
        result: result as unknown as Prisma.InputJsonValue,
      });
      await this.audit.record(tx, {
        actorId: user.profileId,
        action: 'CHANGE_CONFIRMED',
        entity: action.entity,
        entityId: action.entityId,
        outcome: 'SUCCESS',
        details: {
          actionId: action.id,
          field: action.field,
          expectedVersion: action.expectedVersion,
          jobId: job?.id ?? null,
        },
      });
      await this.repository.createSystemMessage(
        tx,
        action.conversationId,
        result.changed.join(' ') + (result.pending.length ? ' ' + result.pending.join(' ') : ''),
        { changeResult: {
          changed: [...result.changed],
          pending: [...result.pending],
          jobId: result.jobId,
        } },
      );
      await this.repository.updateConfirmationCard(
        tx,
        action.conversationId,
        action.id,
        'CONFIRMED',
        result,
      );

      return { kind: 'success', result, action, alreadyConfirmed: false };
    });

    if (outcome.kind === 'not-found') throw new NotFoundException();
    if (outcome.kind === 'expired') throw new ConflictException(outcome.message);
    if (outcome.kind === 'conflict' || outcome.kind === 'forbidden') {
      throw new ConflictException(outcome.message);
    }
    if (outcome.alreadyConfirmed) return outcome.result;

    let verifiedValue: string | null | undefined;
    try {
      verifiedValue = await this.repository.readCurrentValue(
        outcome.action.entity,
        outcome.action.entityId,
      );
    } catch {
      verifiedValue = undefined;
    }
    if (verifiedValue !== outcome.action.newValue) {
      let ticketNumber: number | null = null;
      try {
        ticketNumber = await this.repository.transaction(async (tx) => {
          await this.repository.updateAction(tx, outcome.action.id, { status: 'FAILED' });
          if (outcome.result.jobId) {
            await this.jobs.markFailed(tx, outcome.result.jobId, 'READBACK_MISMATCH');
          }
          const ticket = await this.repository.createVerificationTicket(tx, {
            actionId: outcome.action.id,
            conversationId: outcome.action.conversationId,
            entity: outcome.action.entity,
            entityId: outcome.action.entityId,
            expectedVersion: outcome.action.expectedVersion,
          });
          await this.audit.record(tx, {
            actorId: user.profileId,
            action: 'CHANGE_READBACK_FAILED',
            entity: outcome.action.entity,
            entityId: outcome.action.entityId,
            outcome: 'FAILURE',
            details: { actionId: outcome.action.id, ticketNumber: ticket.number },
          });
          await this.repository.createSystemMessage(
            tx,
            outcome.action.conversationId,
            'Не удалось автоматически проверить результат изменения. Создано срочное обращение №' + ticket.number + '.',
            { ticketNumber: ticket.number, actionId: outcome.action.id },
          );
          await this.repository.updateConfirmationCard(
            tx,
            outcome.action.conversationId,
            outcome.action.id,
            'FAILED',
          );
          return ticket.number;
        });
      } catch {
        throw new ServiceUnavailableException(
          'Не удалось проверить результат изменения. Пожалуйста, обратитесь к менеджеру.',
        );
      }
      throw new ServiceUnavailableException(
        'Не удалось проверить результат изменения. Создано срочное обращение №' + ticketNumber + '.',
      );
    }

    return outcome.result;
  }

  async cancel(user: AuthenticatedUser, actionId: string) {
    const outcome = await this.repository.transaction(async (tx) => {
      const action = await this.repository.lockPendingAction(tx, actionId, user.profileId);
      if (!action) return 'not-found' as const;
      if (action.status === 'CANCELLED') return 'cancelled' as const;
      if (action.status !== 'PENDING') return 'conflict' as const;

      await this.repository.updateAction(tx, action.id, { status: 'CANCELLED' });
      await this.audit.record(tx, {
        actorId: user.profileId,
        action: 'CHANGE_CANCELLED',
        entity: action.entity,
        entityId: action.entityId,
        outcome: 'SUCCESS',
        details: { actionId: action.id, field: action.field },
      });
      await this.repository.updateConfirmationCard(
        tx,
        action.conversationId,
        action.id,
        'CANCELLED',
      );
      await this.repository.createSystemMessage(
        tx,
        action.conversationId,
        'Изменение отменено. Данные не менялись.',
      );
      return 'cancelled' as const;
    });

    if (outcome === 'not-found') throw new NotFoundException();
    if (outcome === 'conflict') {
      throw new ConflictException('Это предложение уже обработано. Данные не менялись.');
    }
    return { cancelled: true };
  }

  private async failPendingAction(
    tx: Prisma.TransactionClient,
    action: PendingAction,
    actorId: string,
    status: Extract<PendingActionStatus, 'FAILED' | 'EXPIRED'>,
    message: string,
  ) {
    await this.repository.updateAction(tx, action.id, { status });
    await this.audit.record(tx, {
      actorId,
      action: status === 'EXPIRED' ? 'CHANGE_EXPIRED' : 'CHANGE_REJECTED',
      entity: action.entity,
      entityId: action.entityId,
      outcome: 'FAILURE',
      details: { actionId: action.id, field: action.field },
    });
    await this.repository.updateConfirmationCard(
      tx,
      action.conversationId,
      action.id,
      status,
    );
    await this.repository.createSystemMessage(tx, action.conversationId, message);
  }
}
