import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import { signSessionId } from './session.guard.js';
import { AuthenticatedUser } from './auth.types.js';

const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 7;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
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
    await this.prisma.session.delete({ where: { id: sessionId } });
  }
}
