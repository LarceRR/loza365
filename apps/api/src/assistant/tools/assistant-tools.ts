import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { CertificatesService } from '../../certificates/certificates.service.js';
import { ChangeRequestsService } from '../../change-requests/change-requests.service.js';
import { KnowledgeService } from '../../knowledge/knowledge.service.js';
import { OrdersService } from '../../orders/orders.service.js';
import { PhotosService } from '../../photos/photos.service.js';
import { HandoffService } from '../../handoff/handoff.service.js';
import { EmailChangeService } from '../../email-change/email-change.service.js';
import { defineAssistantTool } from '../assistant.types.js';
import type { AssistantTool } from '../assistant.types.js';

const orderStatusLabels: Record<string, string> = {
  COMPLETED: 'Выполнен',
  ISSUED: 'Выдан',
  AWAITING_PAYMENT: 'Ожидает оплаты',
};

const paymentStatusLabels: Record<string, string> = {
  PAID: 'Оплачена',
  PENDING: 'Ожидает оплаты',
};

const recipientNameModeLabels: Record<string, string> = {
  NAMED: 'Имя указано заранее',
  AT_ACTIVATION: 'Получатель укажет имя при активации',
};

const nameplateStageLabels: Record<string, string> = {
  NOT_MADE: 'Табличка ещё не изготовлена',
  MADE: 'Табличка изготовлена',
  INSTALLED: 'Табличка установлена',
};

const nameChangeReasonLabels: Record<string, string> = {
  NOT_YOURS: 'Изменение недоступно для этого профиля.',
  ALREADY_ACTIVATED: 'Подарок уже активирован. Изменить имя может только владелец.',
  NOT_ACTIVATED: 'Сначала необходимо активировать сертификат.',
  NAME_NOT_SET: 'Имя будет указано получателем при активации.',
  PLATE_MADE: 'Табличка с именем уже изготовлена. Для изменения обратитесь к менеджеру.',
  DISPUTE: 'Ситуацию должен проверить менеджер.',
};

const questionnaireSchema = z.object({
  question: z.string().trim().min(2).max(300),
  selectionMode: z.enum(['single', 'multiple']),
  options: z.array(z.object({
    id: z.string().trim().min(1).max(40).regex(/^[a-z0-9_-]+$/),
    label: z.string().trim().min(1).max(100),
    description: z.string().trim().min(5).max(180),
  }).strict()).min(2).max(8),
  submitLabel: z.string().trim().min(1).max(40).optional(),
}).strict();

const searchKnowledgeSchema = z
  .object({ query: z.string().min(1).max(300) })
  .strict();
const listCertificatesSchema = z
  .object({
    nameQuery: z.string().max(100).optional(),
    role: z.enum(['buyer', 'owner']).optional(),
    activated: z.boolean().optional(),
  })
  .strict();
const orderStatusSchema = z
  .object({
    orderNumber: z.string().min(1).max(40).optional(),
    certificateNumber: z.string().min(1).max(50).optional(),
  })
  .strict()
  .refine(
    ({ orderNumber, certificateNumber }) =>
      Boolean(orderNumber) !== Boolean(certificateNumber),
  );
const certificateSchema = z
  .object({ certificateNumber: z.string().trim().min(1).max(50) })
  .strict();
const photoDiagnosticsSchema = z
  .object({ certificateNumber: z.string().trim().min(1).max(50) })
  .strict();
const handoffSchema = z.object({
  summary: z.string().trim().min(5).max(500),
  verifiedFacts: z.array(z.string().trim().min(1).max(500)).max(10),
  openQuestion: z.string().trim().min(5).max(500),
  priority: z.enum(['NORMAL', 'URGENT']).optional(),
}).strict();
const profileNameChangeSchema = z
  .object({ newFullName: z.string().min(2).max(100) })
  .strict();
const certificateNameChangeSchema = z
  .object({
    certificateNumber: z.string().trim().min(1).max(50),
    newName: z.string().min(2).max(100),
  })
  .strict();

@Injectable()
export class AssistantTools {
  constructor(
    private readonly knowledge: KnowledgeService,
    private readonly certificates: CertificatesService,
    private readonly orders: OrdersService,
    private readonly changes: ChangeRequestsService,
    private readonly photos: PhotosService,
    private readonly handoff: HandoffService,
    private readonly emailChange: EmailChangeService,
  ) {}

  all(): AssistantTool[] {
    return [
      defineAssistantTool({
        name: 'questionnaire',
        description: 'Use this tool only when the customer must choose between concrete options or select one or more records before you can continue. Check the conversation history first and do not repeat a question already answered. Use regular conversational text for a free-text answer; do not manufacture choices when none exist. Use selectionMode=single when exactly one answer is needed, or multiple when several answers may apply. Generate 2–6 concise options based on verified facts. Every option must include a short, specific description of what this choice does or what happens next. Do not invent records or identifiers.',
        schema: questionnaireSchema,
        execute: async (_context, input) => {
          const ids = input.options.map((option) => option.id);
          if (new Set(ids).size !== ids.length) {
            return { data: { status: 'invalid_options' } };
          }
          return {
            data: {
              status: 'ready',
              questionnaire: { id: randomUUID(), ...input },
            },
          };
        },
      }),
      defineAssistantTool({
        name: 'search_knowledge',
        description:
          'Search published help articles for general service questions. Use this for general information about Loza365; do not use it as a source of facts about a specific customer order or certificate.',
        schema: searchKnowledgeSchema,
        execute: async (_context, { query }) => {
          const articles = await this.knowledge.search(query);
          return {
            data: articles,
            sources: articles.map((article) => ({
              type: 'kb' as const,
              ref: article.id,
              title: article.title,
            })),
          };
        },
      }),
      defineAssistantTool({
        name: 'list_my_certificates',
        description: 'List certificates accessible to the signed-in customer. Use when the customer asks which certificates they have or asks about their own certificate/photos without naming a certificate. Results include a Russian relationshipLabel and canViewPhotos boolean. Use canViewPhotos=true as the only model-side signal that a record is eligible for photo diagnostics; the server independently checks access again. Never request an identifier before searching this list.',
        schema: listCertificatesSchema,
        execute: async (context, filters) => {
          const records = await this.certificates.listForProfile({
            profileId: context.profileId,
            role: 'CLIENT',
          });
          const query = filters.nameQuery?.toLocaleLowerCase('ru-RU');
          const filtered = records.filter((record) => {
            if (filters.role === 'buyer' && record.role !== 'BUYER')
              return false;
            if (filters.role === 'owner' && record.role !== 'OWNER')
              return false;
            if (
              filters.activated !== undefined &&
              record.activated !== filters.activated
            ) {
              return false;
            }
            return (
              !query ||
              record.label.name?.toLocaleLowerCase('ru-RU').includes(query)
            );
          });
          return {
            data: filtered.map(toAssistantCertificateSummary),
            sources: filtered.map((record) => ({
              type: 'db' as const,
              ref: record.code,
              title: `Сертификат ${record.code}`,
            })),
          };
        },
      }),
      defineAssistantTool({
        name: 'get_order_status',
        description:
          'Read the status and payment state of an order accessible to the signed-in customer. Use only after the order or certificate has been identified from the conversation or the customer certificate list. The result contains Russian customer-facing labels.',
        schema: orderStatusSchema,
        execute: async (context, lookup) => {
          const result = await this.orders.getStatus(
            { profileId: context.profileId, role: 'CLIENT' },
            lookup,
          );
          const sources =
            'orderId' in result
              ? [
                  {
                    type: 'db' as const,
                    ref: result.orderId,
                    title: `Заказ ${result.orderId}`,
                  },
                ]
              : [];
          const clientData = 'error' in result
            ? { available: false }
            : {
                available: true,
                orderNumber: result.orderId,
                statusLabel: orderStatusLabels[result.status] ?? 'Статус уточняется',
                paymentStatusLabel: paymentStatusLabels[result.paymentStatus] ?? 'Статус оплаты уточняется',
                items: result.items.map((item) => ({
                  certificateNumber: item.certificateCode,
                  typeLabel: item.type === 'GIFT' ? 'Подарочный сертификат' : 'Сертификат для себя',
                  activationLabel: item.activated ? 'Активирован' : 'Не активирован',
                })),
              };
          return { data: clientData, sources };
        },
      }),
      defineAssistantTool({
        name: 'get_certificate',
        description: 'Read details of a certificate accessible to the signed-in customer. Use only a certificate found in the customer certificate list or clearly identified in the conversation. The result contains Russian customer-facing labels. If unavailable, the result intentionally does not distinguish an unknown certificate from one the customer cannot access.',
        schema: certificateSchema,
        execute: async (context, { certificateNumber }) => {
          const result = await this.certificates.getByCode(
            { profileId: context.profileId, role: 'CLIENT' },
            certificateNumber,
          );
          return {
            data: toAssistantCertificateDetails(result),
            sources:
              'error' in result
                ? []
                : [
                    {
                      type: 'db' as const,
                      ref: result.code,
                      title: `Сертификат ${result.code}`,
                    },
                  ],
          };
        },
      }),
      defineAssistantTool({
        name: 'get_photo_diagnostics',
        description:
          'Diagnose photo and delivery records for a certificate. Use only a certificate marked as eligible for photos by list_my_certificates. The server independently checks ownership before reading photo records. The result contains customer-facing Russian descriptions and confirmed times only. If the records conflict or the delivery state is unknown, the service may create or reuse a manager ticket; report that only when the returned result confirms it.',
        schema: photoDiagnosticsSchema,
        execute: async (context, { certificateNumber }) => {
          const result = await this.photos.getDiagnostics({
            profileId: context.profileId,
            conversationId: context.conversationId,
            certificateNumber,
          });
          return {
            data: toAssistantPhotoDiagnostics(result),
            sources:
              'error' in result
                ? []
                : [{
                    type: 'db' as const,
                    ref: result.certificateNumber,
                    title: 'Диагностика фото сертификата ' + result.certificateNumber,
                  }],
          };
        },
      }),
      defineAssistantTool({
        name: 'create_handoff',
        description: 'Create a support ticket and transfer this conversation to a manager when the customer asks for a human, facts conflict, or the issue cannot safely be resolved. Include only facts already verified by tools. Tell the customer it was transferred only when created is true.',
        schema: handoffSchema,
        execute: async (context, input) => ({
          data: await this.handoff.requestFromAssistant({
            profileId: context.profileId,
            conversationId: context.conversationId,
            summary: input.summary,
            facts: input.verifiedFacts,
            openQuestion: input.openQuestion,
            priority: input.priority,
          }),
        }),
      }),
      defineAssistantTool({
        name: 'start_login_email_change',
        description: 'Start a protected off-chat change of the signed-in account login email. Use only when the customer means login email, not delivery or gift recipient email. Never ask for a password or verification code in chat. Returns a protected form URL; do not claim the email has changed.',
        schema: z.object({}).strict(),
        execute: async (context) => ({ data: await this.emailChange.start(context.profileId) }),
      }),
      defineAssistantTool({
        name: 'propose_profile_name_change',
        description: 'Propose changing the signed-in customer profile full name. This does not change data until the customer confirms the displayed card.',
        schema: profileNameChangeSchema,
        execute: async (context, { newFullName }) => ({
          data: await this.changes.proposeProfileNameChange(context, newFullName),
        }),
      }),
      defineAssistantTool({
        name: 'propose_certificate_name_change',
        description: 'Propose changing the name on a certificate owned by the signed-in customer. The customer must confirm the displayed card.',
        schema: certificateNameChangeSchema,
        execute: async (context, { certificateNumber, newName }) => ({
          data: await this.changes.proposeCertificateNameChange(
            context,
            certificateNumber,
            newName,
          ),
        }),
      }),
      defineAssistantTool({
        name: 'propose_gift_recipient_name_change',
        description: 'Propose changing the recipient name on a gift certificate purchased by the signed-in customer, only before activation. The customer must confirm the displayed card.',
        schema: certificateNameChangeSchema,
        execute: async (context, { certificateNumber, newName }) => ({
          data: await this.changes.proposeGiftRecipientNameChange(
            context,
            certificateNumber,
            newName,
          ),
        }),
      }),
    ];
  }
}

type CertificateRecord = Awaited<
  ReturnType<CertificatesService['listForProfile']>
>[number];

function toAssistantCertificateSummary(record: CertificateRecord) {
  return {
    code: record.code,
    relationshipLabel:
      record.role === 'OWNER'
        ? 'Вы владелец сертификата'
        : 'Вы покупатель сертификата',
    canViewPhotos: record.role === 'OWNER',
    activated: record.activated,
    activationLabel: record.activated ? 'Активирован' : 'Не активирован',
    label: record.label,
  };
}

type CertificateDetails = Awaited<
  ReturnType<CertificatesService['getByCode']>
>;

function toAssistantCertificateDetails(result: CertificateDetails) {
  if ('error' in result) return { available: false };

  return {
    available: true,
    certificateNumber: result.code,
    activationLabel:
      result.status === 'ACTIVE' ? 'Активирован' : 'Ожидает активации',
    ...('recipientName' in result && result.recipientName !== undefined
      ? { recipientName: result.recipientName }
      : {}),
    ...('recipientNameMode' in result && result.recipientNameMode
      ? {
          recipientNameModeLabel:
            recipientNameModeLabels[result.recipientNameMode] ??
            'Порядок указания имени уточняется',
        }
      : {}),
    ...('nameplateStage' in result
      ? {
          nameplateStatusLabel:
            nameplateStageLabels[result.nameplateStage] ??
            'Статус таблички уточняется',
        }
      : {}),
    ...('editable' in result
      ? {
          canChangeName: result.editable,
          ...(!result.editable && result.reason
            ? {
                nameChangeGuidance:
                  nameChangeReasonLabels[result.reason] ??
                  'Возможность изменения нужно уточнить у менеджера.',
              }
            : {}),
        }
      : {}),
  };
}

type PhotoDiagnostics = Awaited<ReturnType<PhotosService['getDiagnostics']>>;

const photoStageLabels: Record<string, string> = {
  VINEYARD: 'Фото лозы',
  NAMEPLATE_READY: 'Фото таблички',
  INSTALLATION: 'Фото установки',
};

function toAssistantPhotoDiagnostics(result: PhotoDiagnostics) {
  if ('error' in result) return { available: false };

  return {
    available: true,
    certificateNumber: result.certificateNumber,
    currentVine: result.currentVine,
    photos: result.photos.map((photo) => ({
      stageLabel: photoStageLabels[photo.stage] ?? 'Фото',
      capturedAtMoscow: photo.capturedAtMoscow,
      reviewDescription: photo.reviewDescription,
      scheduledPublicationAtMoscow: photo.scheduledPublicationAtMoscow,
      deliveries: photo.deliveries.map((delivery) => ({
        channel: delivery.channel === 'CABINET' ? 'личный кабинет' : 'Telegram',
        description: delivery.description,
        nextAttemptAtMoscow: delivery.nextAttemptAtMoscow,
      })),
    })),
    telegramConnected: result.telegramConnected,
    historicalPhotosNotShown: result.historicalPhotosNotShown,
    managerReview: result.handoff
      ? {
          status: result.handoff.created
            ? 'Обращение создано'
            : 'Не удалось создать обращение',
          ...('ticketNumber' in result.handoff
            ? { ticketNumber: result.handoff.ticketNumber }
            : {}),
        }
      : null,
    hasPhotos: result.hasPhotos,
    guidance: result.guidance,
  };
}
