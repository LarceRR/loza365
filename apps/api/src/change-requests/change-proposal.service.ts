import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type { PendingActionEntity, PendingActionField } from '@prisma/client';
import type { AssistantToolContext } from '../assistant/assistant.types.js';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import { AuditService } from '../audit/audit.service.js';
import { CertificatesService } from '../certificates/certificates.service.js';
import { PolicyService } from '../policy/policy.service.js';
import { ProfilesService } from '../profiles/profiles.service.js';
import { ChangeRequestsRepository } from './change-requests.repository.js';
import { normalizePersonName } from '../common/person-name.js';
import { resolveProfileNameChange } from '../profiles/profile-name.js';
import type { ProfileNameChange } from '../profiles/profile-name.js';

export { normalizePersonName } from '../common/person-name.js';

const ACTION_TTL_MS = 10 * 60 * 1_000;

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

@Injectable()
export class ChangeProposalService {
  constructor(
    private readonly repository: ChangeRequestsRepository,
    private readonly profiles: ProfilesService,
    private readonly certificates: CertificatesService,
    private readonly policy: PolicyService,
    private readonly audit: AuditService,
    @Inject(APP_ENV) private readonly environment: AppEnvironment,
  ) {}

  async proposeProfileNameChange(
    context: AssistantToolContext,
    change: ProfileNameChange,
  ) {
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

    const resolution = resolveProfileNameChange(profile.fullName, change);
    if (resolution.status === 'rejected') {
      return resolution.reason === 'INVALID_NAME'
        ? rejected('INVALID_NAME', invalidNameMessage())
        : rejected(
            'PROFILE_NAME_UNRECOGNIZED',
            'Не удалось безопасно определить части ФИО в текущей записи. Уточните полное ФИО, чтобы ничего не изменить случайно.',
          );
    }

    const newValue = resolution.fullName;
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
