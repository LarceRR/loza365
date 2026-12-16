import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import { signSessionId } from './session.guard.js';
import { AuthenticatedUser } from './auth.types.js';

const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 7;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(APP_ENV) private readonly environment: AppEnvironment,
  ) {}

  async listTestProfiles() {
    if (this.environment.NODE_ENV === 'production') {
      throw new ForbiddenException();
    }

    const profiles = await this.prisma.profile.findMany({
      select: { id: true, fullName: true, role: true },
      orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
    });
    return profiles;
  }

  async fakeLogin(profileId: string) {
    if (this.environment.NODE_ENV === 'production') {
      throw new ForbiddenException();
    }

    const profile = await this.prisma.profile.findUnique({
      where: { id: profileId },
      select: { id: true, fullName: true, role: true },
    });
    if (!profile) throw new NotFoundException();

    const id = randomUUID();
    const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
    const session = await this.prisma.session.create({
      data: { id, profileId: profile.id, expiresAt },
    });
    await this.prisma.$transaction(async (tx) => this.audit.record(tx, {
      actorId: profile.id,
      action: 'LOGIN',
      entity: 'SESSION',
      entityId: session.id,
      outcome: 'SUCCESS',
    }));

    return {
      cookieValue: signSessionId(session.id, this.environment.COOKIE_SECRET),
      expiresAt,
      user: {
        profileId: profile.id,
        fullName: profile.fullName,
        role: profile.role,
      } satisfies AuthenticatedUser,
    };
  }

  async logout(sessionId: string): Promise<void> {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId }, select: { profileId: true } });
    if (!session) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.session.delete({ where: { id: sessionId } });
      await this.audit.record(tx, {
        actorId: session.profileId,
        action: 'LOGOUT',
        entity: 'SESSION',
        entityId: sessionId,
        outcome: 'SUCCESS',
      });
    });
  }
}
