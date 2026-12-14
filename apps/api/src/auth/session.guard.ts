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
import type { AuthenticatedRequest, AuthenticatedUser } from './auth.types.js';

export const SESSION_COOKIE = 'sid';

export function signSessionId(sessionId: string, secret: string): string {
  const signature = createHmac('sha256', secret)
    .update(sessionId)
    .digest('base64url');
  return `${sessionId}.${signature}`;
}

export function readSessionCookieHeader(cookieHeader: string | undefined): string | undefined {
  if (!cookieHeader) return undefined;
  const cookie = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  return cookie?.slice(SESSION_COOKIE.length + 1);
}

export function readSessionCookie(request: Request): string | undefined {
  return readSessionCookieHeader(request.headers.cookie);
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_ENV) private readonly environment: AppEnvironment,
  ) {}

  async authenticateCookieHeader(cookieHeader: string | undefined): Promise<{
    sessionId: string;
    user: AuthenticatedUser;
  } | null> {
    const value = readSessionCookieHeader(cookieHeader);
    if (!value) return null;
    const separator = value.lastIndexOf('.');
    if (separator <= 0) return null;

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
    ) return null;

    const session = await this.prisma.session.findFirst({
      where: { id: sessionId, expiresAt: { gt: new Date() } },
      include: { profile: true },
    });
    if (!session) return null;

    return {
      sessionId: session.id,
      user: {
        profileId: session.profileId,
        role: session.profile.role,
        fullName: session.profile.fullName,
      },
    };
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authenticated = await this.authenticateCookieHeader(request.headers.cookie);
    if (!authenticated) throw new UnauthorizedException();

    const method = typeof request.method === 'string' ? request.method.toUpperCase() : 'POST';
    const unsafeMethod = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    const origin = request.headers.origin;
    if (unsafeMethod && origin !== undefined &&
        origin !== new URL(this.environment.WEB_ORIGIN).origin) {
      throw new ForbiddenException('Invalid request origin');
    }

    request.user = authenticated.user;
    request.sessionId = authenticated.sessionId;
    return true;
  }
}
