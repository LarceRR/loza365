import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import { HandoffService } from '../handoff/handoff.service.js';
import { PolicyService } from '../policy/policy.service.js';
import { PhotosRepository } from './photos.repository.js';

type PhotoIssue = {
  summary: string;
  openQuestion: string;
  facts: string[];
};

@Injectable()
export class PhotosService {
  constructor(
    private readonly photos: PhotosRepository,
    private readonly policy: PolicyService,
    private readonly handoff: HandoffService,
    @Inject(APP_ENV) private readonly environment: AppEnvironment,
  ) {}

  async getTelegramConnectionStatus(profileId: string) {
    const connected = await this.photos.isTelegramConnected(profileId);
    return {
      connected,
      statusLabel: connected
        ? 'Telegram-бот подключён к вашему аккаунту.'
        : 'Telegram-бот не подключён к вашему аккаунту.',
    };
  }

  async getDiagnostics(input: {
    profileId: string;
    conversationId: string;
    certificateNumber: string;
  }) {
    const certificate = await this.photos.findCertificateForAccess(
      input.certificateNumber.trim(),
    );

    // Do not fetch Photo or Delivery rows until ownership has been checked.
    if (
      !certificate ||
      !this.policy.canViewPhotos(
        { profileId: input.profileId, role: 'CLIENT' },
        certificate,
        new Date(this.environment.FIXED_NOW),
      ).allowed
    ) {
      return { error: 'NOT_FOUND_OR_FORBIDDEN' as const };
    }

    const now = new Date(this.environment.FIXED_NOW);
    const [assignments, telegramConnected] = await Promise.all([
      this.photos.findAssignmentsWithPhotos(certificate.id, input.profileId),
      this.photos.isTelegramConnected(input.profileId),
    ]);
    const currentAssignment = assignments.find(
      ({ fromAt, untilAt }) =>
        fromAt <= now && (untilAt === null || untilAt > now),
    );

    let issue: PhotoIssue | null = null;
    const historicalPhotos = assignments
      .filter((assignment) => assignment.id !== currentAssignment?.id)
      .reduce((count, assignment) => count + assignment.photos.length, 0);

    if (
      historicalPhotos > 0 &&
      (!currentAssignment || currentAssignment.photos.length === 0)
    ) {
      issue = {
        summary: 'Фото относится к прежней лозе',
        openQuestion: 'Проверить текущую привязку лозы и актуальность фотографий.',
        facts: [
          'В истории сертификата есть фотографии, привязанные к завершённой лозе.',
          'Текущая привязка лозы не найдена; старые фотографии не показаны как актуальные.',
        ],
      };
    }

    const currentPhotos = currentAssignment?.photos ?? [];
    const diagnosedPhotos = currentPhotos.map((photo) => {
      const deliveries = photo.deliveries.map((delivery) => {
        const description = describeDelivery(
          delivery,
          telegramConnected,
          photo.scheduledPublicationAt,
          photo.reviewStatus,
          now,
        );

        if (!issue && delivery.status === 'UNKNOWN') {
          issue = {
            summary:
              delivery.channel === 'TELEGRAM'
                ? 'Сбой отправки фото в Telegram'
                : 'Неизвестен статус публикации фото',
            openQuestion: 'Проверить фактический статус фото и канал доставки.',
            facts: [
              'Для одного из каналов доставки сохранён статус UNKNOWN.',
              'По этим данным нельзя утверждать ни доставку, ни недоставку.',
            ],
          };
        } else if (
          !issue &&
          delivery.status === 'REVOKED'
        ) {
          issue = {
            summary:
              delivery.channel === 'CABINET'
                ? 'Фото исчезло из кабинета'
                : 'Отправка фото в Telegram отозвана',
            openQuestion: 'Уточнить причину отзыва и текущее состояние публикации.',
            facts: [
              'Статус доставки REVOKED; причина отзыва не установлена.',
            ],
          };
        } else if (
          !issue &&
          delivery.status === 'SKIPPED' &&
          delivery.reason === 'BOT_NOT_CONNECTED' &&
          telegramConnected
        ) {
          issue = {
            summary: 'Причина доставки фото не соответствует текущему подключению',
            openQuestion: 'Проверить актуальную причину пропуска отправки в Telegram.',
            facts: [
              'В доставке сохранена причина BOT_NOT_CONNECTED.',
              'При этом у клиента сейчас есть активное подключение Telegram-бота.',
              'Повторная отправка в данных не запланирована.',
            ],
          };
        } else if (
          !issue &&
          delivery.status === 'FAILED' &&
          delivery.nextAttemptAt !== null &&
          delivery.nextAttemptAt <= now
        ) {
          issue = {
            summary: 'Срок повторной отправки фото истёк',
            openQuestion: 'Проверить, почему повторная отправка не состоялась и как доставить фото.',
            facts: [
              'Сохранённое время повторной отправки уже прошло.',
              'Статус доставки по-прежнему FAILED, новой попытки в данных нет.',
            ],
          };
        } else if (
          !issue &&
          delivery.status === 'FAILED' &&
          (delivery.reason === 'UNKNOWN' ||
            delivery.attempts[0]?.errorCode === 'UNKNOWN')
        ) {
          issue = {
            summary: 'Сбой отправки фото в Telegram',
            openQuestion: 'Уточнить причину ошибки и возможность повторной отправки.',
            facts: [
              'Последняя попытка доставки завершилась ошибкой UNKNOWN.',
              'Достоверная причина сбоя в данных отсутствует.',
            ],
          };
        }

        return {
          channel: delivery.channel,
          status: delivery.status,
          reason: delivery.reason,
          description,
          nextAttemptAt:
            delivery.nextAttemptAt && delivery.nextAttemptAt > now
              ? delivery.nextAttemptAt.toISOString()
              : null,
          nextAttemptAtMoscow:
            delivery.nextAttemptAt && delivery.nextAttemptAt > now
              ? formatMoscow(delivery.nextAttemptAt)
              : null,
        };
      });

      const published = photo.deliveries.some(
        (delivery) =>
          delivery.status === 'VISIBLE' || delivery.status === 'SENT',
      );
      if (
        !issue &&
        photo.reviewStatus === 'REJECTED' &&
        published
      ) {
        issue = {
          summary: 'Противоречие статуса фото и публикации',
          openQuestion: 'Сверить результат проверки фото с фактическими статусами публикации.',
          facts: [
            'У фото статус проверки REJECTED.',
            'При этом хотя бы один канал доставки сообщает о публикации или отправке.',
            'По противоречивым данным нельзя делать вывод о текущем статусе фото.',
          ],
        };
      }

      return {
        stage: photo.stage,
        capturedAtMoscow: formatMoscow(photo.capturedAt),
        reviewStatus: photo.reviewStatus,
        reviewDescription:
          photo.reviewStatus === 'APPROVED'
            ? 'Снимок прошёл проверку.'
            : photo.reviewStatus === 'PENDING'
              ? 'Снимок проходит проверку.'
              : 'Проверка отклонила снимок; при расхождении статусов требуется сверка.',
        scheduledPublicationAtMoscow: photo.scheduledPublicationAt
          ? formatMoscow(photo.scheduledPublicationAt)
          : null,
        deliveries,
      };
    });

    const handoff = issue
      ? await this.handoff.requestFromAssistant({
          profileId: input.profileId,
          conversationId: input.conversationId,
          summary: issue.summary,
          facts: [
            'Сертификат ' + input.certificateNumber.trim() + '.',
            ...issue.facts,
          ],
          openQuestion: issue.openQuestion,
          priority: 'URGENT',
        })
      : null;

    return {
      certificateNumber: input.certificateNumber.trim(),
      currentVine: currentAssignment
        ? {
            variety: currentAssignment.vine.variety,
            plot: currentAssignment.vine.plot,
            row: currentAssignment.vine.row,
            bush: currentAssignment.vine.bush,
          }
        : null,
      photos: diagnosedPhotos,
      telegramConnected,
      historicalPhotosNotShown: historicalPhotos > 0,
      handoff,
      hasPhotos: diagnosedPhotos.length > 0,
      guidance: issue
        ? handoff?.created
          ? 'Данные требуют проверки менеджером. Обращение сохранено.'
          : handoff
            ? 'Данные требуют проверки менеджером, но обращение пока не удалось зарегистрировать.'
            : 'Данные требуют проверки менеджером.'
        : diagnosedPhotos.length === 0
          ? 'Снимка пока нет. Дату публикации назвать нельзя.'
          : null,
    };
  }
}

function describeDelivery(
  delivery: {
    channel: 'CABINET' | 'TELEGRAM';
    status:
      | 'VISIBLE'
      | 'NOT_PUBLISHED'
      | 'PENDING'
      | 'SCHEDULED'
      | 'SENT'
      | 'SKIPPED'
      | 'FAILED'
      | 'REVOKED'
      | 'UNKNOWN';
    reason: string | null;
    nextAttemptAt: Date | null;
  },
  telegramConnected: boolean,
  scheduledPublicationAt: Date | null,
  reviewStatus: 'APPROVED' | 'PENDING' | 'REJECTED',
  now: Date,
): string {
  if (delivery.status === 'VISIBLE') return 'Фото видно в личном кабинете.';
  if (delivery.status === 'SENT') {
    return 'Фото отправлено в Telegram. Это не подтверждает прочтение сообщения.';
  }
  if (delivery.status === 'NOT_PUBLISHED') {
    return reviewStatus === 'PENDING'
      ? 'Снимок проходит проверку. Публикация ещё не состоялась; срок не указан.'
      : 'Фото ещё не опубликовано.';
  }
  if (delivery.status === 'PENDING') {
    return delivery.channel === 'TELEGRAM'
      ? 'Фото ожидает отправки в Telegram. Срок не указан.'
      : 'Публикация ожидает обработки.';
  }
  if (delivery.status === 'SCHEDULED') {
    const date = scheduledPublicationAt
      ? formatMoscow(scheduledPublicationAt)
      : null;
    return date
      ? 'Публикация запланирована на ' + date + ' МСК.'
      : 'Публикация запланирована, точное время не указано.';
  }
  if (delivery.status === 'SKIPPED') {
    if (
      delivery.channel === 'TELEGRAM' &&
      delivery.reason === 'BOT_NOT_CONNECTED' &&
      !telegramConnected
    ) {
      return 'В Telegram не отправлено: бот сейчас не подключён.';
    }
    return 'Отправка пропущена; нужна дополнительная проверка.';
  }
  if (delivery.status === 'FAILED') {
    return delivery.nextAttemptAt && delivery.nextAttemptAt > now
      ? 'Отправка не удалась. Повтор запланирован на ' +
          formatMoscow(delivery.nextAttemptAt) +
          ' МСК.'
      : delivery.nextAttemptAt
        ? 'Срок повтора прошёл, статус отправки не обновился.'
        : 'Отправка не удалась; срок повтора не указан.';
  }
  if (delivery.status === 'REVOKED') {
    return 'Публикация отозвана. Причина отзыва неизвестна.';
  }
  return 'Статус доставки не установлен.';
}

function formatMoscow(value: Date): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(value);
}
