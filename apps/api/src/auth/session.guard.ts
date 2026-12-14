import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Request } from 'express';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthenticatedRequest } from './auth.types.js';

export const SESSION_COOKIE = 'sid';

export function signSessionId(sessionId: string, secret: string): string {
  const signature = createHmac('sha256', secret)
    .update(sessionId)
    .digest('base64url');
  return `${sessionId}.${signature}`;
}

export function readSessionCookie(request: Request): string | undefined {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) return undefined;

  const cookie = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));

  return cookie?.slice(SESSION_COOKIE.length + 1);
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_ENV) private readonly environment: AppEnvironment,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const value = readSessionCookie(request);
    if (!value) throw new UnauthorizedException();

    const separator = value.lastIndexOf('.');
    if (separator <= 0) throw new UnauthorizedException();

    const sessionId = value.slice(0, separator);
    const suppliedSignature = Buffer.from(value.slice(separator + 1));
    const expectedSignature = Buffer.from(
      createHmac('sha256', this.environment.COOKIE_SECRET)
        .update(sessionId)
        .digest('base64url'),
    );
    if (
      suppliedSignature.length !== expectedSignature.length ||
      !timingSafeEqual(suppliedSignature, expectedSignature)
    ) {
      throw new UnauthorizedException();
    }

    const session = await this.prisma.session.findFirst({
      where: { id: sessionId, expiresAt: { gt: new Date() } },
      include: { profile: true },
    });
    if (!session) throw new UnauthorizedException();

    // CSRF validation runs after session validation so missing/forged cookies
    // consistently produce 401, including minimal request objects in unit tests.
    // A missing method is treated as unsafe rather than bypassing Origin checks.
    const method =
      typeof request.method === 'string' ? request.method.toUpperCase() : 'POST';
    const unsafeMethod = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    const origin = request.headers.origin;
    if (
      unsafeMethod &&
      origin !== undefined &&
      origin !== new URL(this.environment.WEB_ORIGIN).origin
    ) {
      throw new ForbiddenException('Invalid request origin');
    }

    request.user = {
      profileId: session.profileId,
      role: session.profile.role,
      fullName: session.profile.fullName,
    };
    request.sessionId = session.id;
    return true;
  }
}
