import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

const PASSWORD_VERIFICATION_TTL_MS = 10 * 60 * 1000;
const EMAIL_TOKEN_TTL_MS = 60 * 60 * 1000;

@Injectable()
export class EmailChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async start(profileId: string) {
    const profile = await this.prisma.profile.findUnique({
      where: { id: profileId },
      select: { id: true },
    });
    if (!profile) throw new NotFoundException();
    const request = await this.prisma.$transaction(async (tx) => {
      const created = await tx.emailChangeRequest.create({
        data: { id: randomUUID(), profileId },
        select: { id: true, status: true, createdAt: true },
      });
      await this.audit.record(tx, {
        actorId: profileId,
        action: 'EMAIL_CHANGE_STARTED',
        entity: 'EMAIL_CHANGE',
        entityId: created.id,
        outcome: 'SUCCESS',
      });
      return created;
    });
    return {
      requestId: request.id,
      status: request.status,
      url: `/account/email-change?req=${request.id}`,
    };
  }

  async get(profileId: string, requestId: string) {
    const request = await this.prisma.emailChangeRequest.findFirst({
      where: { id: requestId, profileId },
      select: { id: true, status: true, expiresAt: true, createdAt: true },
    });
    if (!request) throw new NotFoundException();
    return request;
  }

  async verifyPassword(profileId: string, requestId: string, password: string) {
    const request = await this.prisma.emailChangeRequest.findFirst({
      where: { id: requestId, profileId },
      select: { id: true, status: true },
    });
    if (!request) throw new NotFoundException();
    if (request.status !== 'STARTED') throw new ConflictException('Запрос уже обработан.');
    const profile = await this.prisma.profile.findUnique({
      where: { id: profileId },
      select: { passwordHash: true },
    });
    if (!profile || !verifyScryptPassword(password, profile.passwordHash)) {
      await this.auditEvent(profileId, requestId, 'EMAIL_CHANGE_PASSWORD_REJECTED', 'FAILURE');
      throw new BadRequestException('Неверный текущий пароль.');
    }
    await this.prisma.emailChangeRequest.update({
      where: { id: requestId },
      data: { passwordVerifiedAt: new Date() },
    });
    await this.auditEvent(profileId, requestId, 'EMAIL_CHANGE_PASSWORD_VERIFIED', 'SUCCESS');
    return { verified: true, nextStep: 'NEW_EMAIL' as const };
  }

  async submitNewEmail(profileId: string, requestId: string, rawEmail: string) {
    if (process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException('Email delivery is not configured for production.');
    }
    const email = rawEmail.trim().toLocaleLowerCase('en-US');
    if (!zEmail(email)) throw new BadRequestException('Укажите корректный адрес электронной почты.');
    const request = await this.prisma.emailChangeRequest.findFirst({
      where: { id: requestId, profileId },
    });
    if (!request) throw new NotFoundException();
    if (request.status !== 'STARTED') throw new ConflictException('Запрос уже обработан.');
    if (!request.passwordVerifiedAt ||
        Date.now() - request.passwordVerifiedAt.getTime() > PASSWORD_VERIFICATION_TTL_MS) {
      throw new GoneException('Проверка пароля истекла. Начните заново.');
    }
    const current = await this.prisma.profile.findUnique({
      where: { id: profileId },
      select: { loginEmail: true },
    });
    if (current?.loginEmail.toLocaleLowerCase('en-US') === email) {
      throw new BadRequestException('Это уже текущий адрес для входа.');
    }
    const existing = await this.prisma.profile.findUnique({
      where: { loginEmail: email },
      select: { id: true },
    });
    if (existing) throw new ConflictException('Этот адрес уже используется.');
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + EMAIL_TOKEN_TTL_MS);
    await this.prisma.$transaction(async (tx) => {
      await tx.emailChangeRequest.update({
        where: { id: requestId },
        data: { newEmail: email, tokenHash, status: 'PENDING', expiresAt },
      });
      if (process.env.NODE_ENV !== 'production') {
        await tx.devMail.create({
          data: {
            id: randomUUID(),
            requestId,
            recipient: email,
            subject: 'Подтверждение смены почты Loza365',
            confirmationUrl: `/account/email-change/confirm?token=${encodeURIComponent(token)}`,
          },
        });
      }
      await this.audit.record(tx, {
        actorId: profileId,
        action: 'EMAIL_CHANGE_EMAIL_SUBMITTED',
        entity: 'EMAIL_CHANGE',
        entityId: requestId,
        outcome: 'SUCCESS',
      });
    });
    return { sent: true, expiresAt: expiresAt.toISOString(), message: 'Письмо отправлено. Старый адрес продолжает работать до подтверждения.' };
  }

  async confirm(token: string) {
    if (token.length < 32 || token.length > 200) throw new GoneException('Ссылка недействительна или устарела.');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const candidate = await this.prisma.emailChangeRequest.findUnique({
      where: { tokenHash },
      select: { id: true, status: true, expiresAt: true },
    });
    if (candidate?.status === 'PENDING' && candidate.expiresAt && candidate.expiresAt.getTime() <= Date.now()) {
      await this.prisma.$transaction(async (tx) => {
        await tx.emailChangeRequest.updateMany({
          where: { id: candidate.id, status: 'PENDING', tokenHash },
          data: { status: 'EXPIRED', tokenHash: null },
        });
        // Keep the simulated email as history, but remove its expired one-time URL.
        await tx.devMail.updateMany({
          where: { requestId: candidate.id },
          data: { confirmationUrl: '' },
        });
      });
      throw new GoneException('Ссылка недействительна или устарела.');
    }
    const result = await this.prisma.$transaction(async (tx) => {
      const request = await tx.emailChangeRequest.findUnique({
        where: { tokenHash },
      });
      if (!request || request.status !== 'PENDING' || !request.expiresAt ||
          request.expiresAt.getTime() <= Date.now() || !request.newEmail) {
        throw new GoneException('Ссылка недействительна или устарела.');
      }
      const collision = await tx.profile.findFirst({
        where: { loginEmail: request.newEmail, NOT: { id: request.profileId } },
        select: { id: true },
      });
      if (collision) throw new ConflictException('Этот адрес уже используется.');
      const claimed = await tx.emailChangeRequest.updateMany({
        where: { id: request.id, status: 'PENDING', tokenHash, expiresAt: { gt: new Date() } },
        data: { status: 'CONFIRMED', confirmedAt: new Date(), tokenHash: null },
      });
      if (claimed.count !== 1) throw new GoneException('Ссылка уже использована или устарела.');
      // The inbox entry remains visible as a used email; the consumed token does not.
      await tx.devMail.updateMany({
        where: { requestId: request.id },
        data: { confirmationUrl: '' },
      });
      await tx.profile.update({
        where: { id: request.profileId },
        data: { loginEmail: request.newEmail, revision: { increment: 1 } },
      });
      await this.audit.record(tx, {
        actorId: request.profileId,
        action: 'EMAIL_CHANGE_CONFIRMED',
        entity: 'PROFILE',
        entityId: request.profileId,
        outcome: 'SUCCESS',
        details: { requestId: request.id },
      });
      return { changed: true };
    });
    return result;
  }

  async mailbox() {
    if (process.env.NODE_ENV === 'production') throw new NotFoundException();
    const messages = await this.prisma.devMail.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        recipient: true,
        subject: true,
        confirmationUrl: true,
        createdAt: true,
        request: { select: { status: true, expiresAt: true } },
      },
    });
    const now = new Date();
    return messages.map(({ request, ...mail }) => {
      const expired = request.status === 'PENDING' &&
        request.expiresAt !== null && request.expiresAt.getTime() <= now.getTime();
      const status = expired ? 'EXPIRED' : request.status;
      return {
        ...mail,
        status,
        // Do not return an already-used or expired one-time token to the UI.
        confirmationUrl: status === 'PENDING' ? mail.confirmationUrl : null,
      };
    });
  }

  async resetMailbox() {
    if (process.env.NODE_ENV === 'production') throw new NotFoundException();
    await this.prisma.devMail.deleteMany();
    return { reset: true };
  }

  private async auditEvent(actorId: string, entityId: string, action: string, outcome: 'SUCCESS' | 'FAILURE') {
    await this.prisma.$transaction(async (tx) => this.audit.record(tx, {
      actorId, action, entity: 'EMAIL_CHANGE', entityId, outcome,
    }));
  }
}

function verifyScryptPassword(password: string, stored: string): boolean {
  const [algorithm, salt, expectedHex] = stored.split('$');
  if (algorithm !== 'scrypt' || !salt || !expectedHex || !/^[a-f0-9]{128}$/i.test(expectedHex)) return false;
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function zEmail(value: string): boolean {
  return value.length <= 255 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
