import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type {
  PendingAction,
  PendingActionEntity,
  PendingActionField,
  PendingActionStatus,
  Prisma,
} from '@prisma/client';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { AssistantToolContext } from '../assistant/assistant.types.js';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import { AuditService } from '../audit/audit.service.js';
import { CertificatesService } from '../certificates/certificates.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { PolicyService } from '../policy/policy.service.js';
import { ProfilesService } from '../profiles/profiles.service.js';
import { ChangeRequestsRepository } from './change-requests.repository.js';

const ACTION_TTL_MS = 10 * 60 * 1_000;

export interface ChangeResult {
  changed: string[];
  pending: string[];
  jobId: string | null;
}

type ProposalInput = {
  entity: PendingActionEntity;
  entityId: string;
  field: PendingActionField;
  oldValue: string | null;
  newValue: string;
  expectedVersion: number;
  label: string;
  pdfReissue: boolean;
};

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

  async proposeProfileNameChange(context: AssistantToolContext, rawName: string) {
    const newValue = normalizePersonName(rawName);
    if (!newValue) return rejected('INVALID_NAME', invalidNameMessage());

    const profile = await this.profiles.findById(context.profileId);
    if (!profile) {
      return rejected('NOT_FOUND_OR_FORBIDDEN', 'Не удалось проверить профиль для изменения.');
    }
    const decision = this.policy.canEditProfileName(
      { profileId: context.profileId, role: 'CLIENT' },
      profile.id,
    );
    if (!decision.allowed) {
      return rejected('NOT_ALLOWED', 'Изменить ФИО можно только в собственном клиентском профиле.');
    }
    if (profile.fullName === newValue) {
      return rejected('NO_CHANGE', 'Новое ФИО совпадает с текущим. Изменения не требуются.');
    }

    return this.createProposal(context, {
      entity: 'PROFILE',
      entityId: profile.id,
      field: 'PROFILE_FULL_NAME',
      oldValue: profile.fullName,
      newValue,
      expectedVersion: profile.revision,
      label: 'ФИО профиля',
      pdfReissue: false,
    });
  }

  async proposeCertificateNameChange(
    context: AssistantToolContext,
    certificateNumber: string,
    rawName: string,
  ) {
    const newValue = normalizePersonName(rawName);
    if (!newValue) return rejected('INVALID_NAME', invalidNameMessage());

    const user = { profileId: context.profileId, role: 'CLIENT' as const };
    const certificate = await this.certificates.findForNameChange(user, certificateNumber);
    if (!certificate) {
      return rejected('NOT_FOUND_OR_FORBIDDEN', 'Не удалось найти сертификат или у вас нет прав на его изменение.');
    }
    const decision = this.policy.canEditCertificateName(
      user,
      certificate,
      new Date(this.environment.FIXED_NOW),
    );
    if (!decision.allowed) {
      return rejected('NOT_ALLOWED', policyMessage(decision.reason));
    }
    if (certificate.recipientName === newValue) {
      return rejected('NO_CHANGE', 'Это имя уже указано в сертификате. Изменения не требуются.');
    }

    return this.createProposal(context, {
      entity: 'CERTIFICATE',
      entityId: certificate.id,
      field: 'CERTIFICATE_RECIPIENT_NAME',
      oldValue: certificate.recipientName,
      newValue,
      expectedVersion: certificate.revision,
      label: 'Имя в сертификате №' + certificate.code,
      pdfReissue: true,
    });
  }

  async proposeGiftRecipientNameChange(
    context: AssistantToolContext,
    certificateNumber: string,
    rawName: string,
  ) {
    const newValue = normalizePersonName(rawName);
    if (!newValue) return rejected('INVALID_NAME', invalidNameMessage());

    const user = { profileId: context.profileId, role: 'CLIENT' as const };
    const certificate = await this.certificates.findForNameChange(user, certificateNumber);
    if (!certificate) {
      return rejected('NOT_FOUND_OR_FORBIDDEN', 'Не удалось найти сертификат или у вас нет прав на его изменение.');
    }
    const decision = this.policy.canEditGiftRecipientName(user, certificate);
    if (!decision.allowed) {
      return rejected('NOT_ALLOWED', policyMessage(decision.reason));
    }
    if (certificate.recipientName === newValue) {
      return rejected('NO_CHANGE', 'Это имя уже указано в подарке. Изменения не требуются.');
    }

    return this.createProposal(context, {
      entity: 'CERTIFICATE',
      entityId: certificate.id,
      field: 'GIFT_RECIPIENT_NAME',
      oldValue: certificate.recipientName,
      newValue,
      expectedVersion: certificate.revision,
      label: 'Имя получателя подарка №' + certificate.code,
      pdfReissue: true,
    });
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

  private async createProposal(context: AssistantToolContext, input: ProposalInput) {
    const conversation = await this.repository.findOwnedConversation(
      context.conversationId,
      context.profileId,
    );
    if (!conversation) {
      return rejected('CONVERSATION_NOT_FOUND', 'Не удалось проверить текущий диалог. Попробуйте ещё раз.');
    }

    const expiresAt = new Date(Date.now() + ACTION_TTL_MS);
    const action = await this.repository.transaction(async (tx) => {
      if (context.assistantTaskId) {
        const existing = await this.repository.findBySourceTask(
          tx,
          context.assistantTaskId,
        );
        if (existing) {
          const sameProposal =
            existing.profileId === context.profileId &&
            existing.conversationId === context.conversationId &&
            existing.entity === input.entity &&
            existing.entityId === input.entityId &&
            existing.field === input.field &&
            existing.oldValue === input.oldValue &&
            existing.newValue === input.newValue &&
            existing.expectedVersion === input.expectedVersion;
          if (!sameProposal) {
            throw new ConflictException(
              'This assistant task already created a different change proposal',
            );
          }
          return existing;
        }
      }

      const previousActions = await this.repository.cancelPending(tx, {
        profileId: context.profileId,
        entity: input.entity,
        entityId: input.entityId,
        field: input.field,
      });
      for (const previousAction of previousActions) {
        await this.repository.updateConfirmationCard(
          tx,
          previousAction.conversationId,
          previousAction.id,
          'CANCELLED',
        );
        await this.audit.record(tx, {
          actorId: context.profileId,
          action: 'CHANGE_SUPERSEDED',
          entity: input.entity,
          entityId: input.entityId,
          outcome: 'SUCCESS',
          details: { actionId: previousAction.id, field: input.field },
        });
      }

      const created = await this.repository.createPending(tx, {
        profileId: context.profileId,
        conversationId: context.conversationId,
        entity: input.entity,
        entityId: input.entityId,
        field: input.field,
        oldValue: input.oldValue,
        newValue: input.newValue,
        expectedVersion: input.expectedVersion,
        expiresAt,
        ...(context.assistantTaskId
          ? { sourceTaskId: context.assistantTaskId }
          : {}),
      });
      await this.audit.record(tx, {
        actorId: context.profileId,
        action: 'CHANGE_PROPOSED',
        entity: input.entity,
        entityId: input.entityId,
        outcome: 'SUCCESS',
        details: {
          actionId: created.id,
          field: input.field,
          expectedVersion: input.expectedVersion,
        },
      });
      return created;
    });

    return {
      status: 'confirmation_required' as const,
      actionId: action.id,
      expiresAt: action.expiresAt.toISOString(),
      diff: {
        label: input.label,
        oldValue: input.oldValue,
        newValue: input.newValue,
        pdfReissue: input.pdfReissue,
      },
    };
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

export function normalizePersonName(value: string): string | null {
  const normalized = value.trim().replace(/\s+/gu, ' ');
  if (
    normalized.length < 2 ||
    normalized.length > 100 ||
    !/^[\p{L}]+(?:[ '\u2019-][\p{L}]+)*$/u.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

function rejected(code: string, message: string) {
  return { status: 'rejected' as const, code, message };
}

function invalidNameMessage() {
  return 'Укажите имя длиной от 2 до 100 символов. Допускаются буквы, пробелы, дефис и апостроф.';
}

function policyMessage(reason: string) {
  switch (reason) {
    case 'ALREADY_ACTIVATED':
      return 'Подарок уже активирован. После активации изменить имя может только владелец сертификата из своего профиля.';
    case 'NOT_ACTIVATED':
      return 'Сертификат ещё не активирован. Изменить имя владелец сможет после активации.';
    case 'NAME_NOT_SET':
      return 'Имя в сертификате ещё не задано. Получатель сможет указать его самостоятельно при активации.';
    case 'PLATE_MADE':
      return 'Табличка с именем уже изготовлена. Такое изменение должен проверить менеджер.';
    default:
      return 'У вас нет прав на это изменение.';
  }
}
