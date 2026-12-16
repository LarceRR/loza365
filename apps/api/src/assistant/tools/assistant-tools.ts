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
        description: 'Use this tool whenever you need the customer to answer something before you can safely or correctly continue: ask for clarification, request missing information, offer a choice, or confirm the intent of the customer. ALWAYS use this tool instead of putting a question or answer-request in an ordinary assistant message. This rule is semantic: apply it regardless of punctuation or wording; do not rely on the presence of a question mark or keyword matching. Before asking, inspect the full conversation and all previous questionnaire answers. Never repeat a question or request information the customer has already provided or selected. If the intent and required facts are already clear, do not call this tool; proceed with the answer or action. Use selectionMode=single when exactly one answer is needed, or multiple when several answers may apply. Generate 2–6 concise, mutually clear options. EVERY option MUST include a short, specific description (one brief sentence, ideally 4–12 words) explaining what this choice does, what the customer will get, or what happens next. Do not merely repeat the option label; make each description distinct and relevant to that option. When choices depend on certificates, orders, or other stored data, call the relevant read tools first and build options only from their returned records; descriptions must identify the actual record or next step without inventing details. Never ask the customer to type an identifier, name, or explanation manually; provide useful choices and a safe “Не уверен(а)” option when appropriate. Do not invent database records.',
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
          'Search published help articles for general service questions.',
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
        description: 'List every certificate accessible to the signed-in customer. Call this before asking the customer for a certificate number when they ask about their own photos or certificates without naming a specific certificate. For photo diagnostics, only records with role OWNER are eligible; BUYER records do not grant photo access. If there is exactly one OWNER record, use its code automatically; if there are several, call questionnaire with options based only on the returned OWNER records. Never ask the customer to type a certificate number and never guess.',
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
            data: filtered,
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
          'Read an order status by order number or certificate number.',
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
            ? result
            : {
                ...result,
                status: orderStatusLabels[result.status] ?? 'Статус уточняется',
                paymentStatus: paymentStatusLabels[result.paymentStatus] ?? 'Статус оплаты уточняется',
              };
          return { data: clientData, sources };
        },
      }),
      defineAssistantTool({
        name: 'get_certificate',
        description: 'Read a certificate accessible to the signed-in customer.',
        schema: certificateSchema,
        execute: async (context, { certificateNumber }) => {
          const result = await this.certificates.getByCode(
            { profileId: context.profileId, role: 'CLIENT' },
            certificateNumber,
          );
          return {
            data: result,
            sources:
              typeof result.code === 'string'
                ? [
                    {
                      type: 'db' as const,
                      ref: result.code,
                      title: `Сертификат ${result.code}`,
                    },
                  ]
                : [],
          };
        },
      }),
      defineAssistantTool({
        name: 'get_photo_diagnostics',
        description:
          'Diagnose all photo and delivery records for a certificate. Use when the customer asks why a photo has not arrived, is missing, or has different statuses across the cabinet and Telegram. The server checks ownership before reading photo records. Explain the supplied reviewDescription and delivery descriptions in natural Russian; these are the customer-facing status explanations. Never expose internal status codes or promise automatic delivery or a timeline unless the returned descriptions provide that fact. If facts conflict or delivery status is unknown, the tool creates or reuses a manager ticket and returns its ticket number. Never claim a handoff unless this tool returns a handoff object.',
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
        description: 'Create a support ticket and transfer this conversation to a manager when the customer explicitly asks for a human, facts conflict, or the issue cannot safely be resolved. Include only facts already verified by tools. Tell the customer it was transferred only when created is true.',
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
        description: 'Start a protected off-chat change of the signed-in account login email. Use only after clarifying that the customer means login email, not delivery or gift recipient email. Never ask for a password or verification code in chat. Returns a protected form URL; do not claim the email has changed.',
        schema: z.object({}).strict(),
        execute: async (context) => ({ data: await this.emailChange.start(context.profileId) }),
      }),
      defineAssistantTool({
        name: 'propose_profile_name_change',
        description: 'Propose changing the signed-in customer profile full name. This never changes data until the customer confirms the displayed card.',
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
        description: 'Propose changing the named recipient of a gift certificate purchased by the signed-in customer, only before activation. The customer must confirm the displayed card.',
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

function toAssistantPhotoDiagnostics(
  result: Awaited<ReturnType<PhotosService['getDiagnostics']>>,
) {
  if ('error' in result) return result;
  return {
    certificateNumber: result.certificateNumber,
    currentVine: result.currentVine,
    photos: result.photos.map((photo) => ({
      capturedAtMoscow: photo.capturedAtMoscow,
      reviewDescription: photo.reviewDescription,
      scheduledPublicationAtMoscow: photo.scheduledPublicationAtMoscow,
      deliveries: photo.deliveries.map((delivery) => ({
        channel: delivery.channel === 'CABINET' ? 'личный кабинет' : 'Telegram',
        description: delivery.description,
      })),
    })),
    telegramConnected: result.telegramConnected,
    historicalPhotosNotShown: result.historicalPhotosNotShown,
    handoff: result.handoff
      ? {
          created: result.handoff.created,
          ...('ticketNumber' in result.handoff
            ? { ticketNumber: result.handoff.ticketNumber }
            : {}),
        }
      : null,
    hasPhotos: result.hasPhotos,
    guidance: result.guidance,
  };
}
