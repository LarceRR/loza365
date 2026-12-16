import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { describe, expect, it, vi } from 'vitest';
import { validateEnvironment } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { RolesGuard } from './roles.guard.js';
import { ROLES_KEY } from './roles.decorator.js';
import { SessionGuard } from './session.guard.js';

describe('SessionGuard', () => {
  const environment = validateEnvironment({ NODE_ENV: 'test' });

  it('rejects a request without a session cookie with HTTP 401', async () => {
    const findFirst = vi.fn();
    const prisma = {
      session: { findFirst },
    } as unknown as PrismaService;
    const guard = new SessionGuard(prisma, environment);
    const context = new ExecutionContextHost([{ headers: {} }]);

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('rejects a cookie with a forged signature with HTTP 401', async () => {
    const findFirst = vi.fn();
    const prisma = {
      session: { findFirst },
    } as unknown as PrismaService;
    const guard = new SessionGuard(prisma, environment);
    const context = new ExecutionContextHost([
      {
        headers: {
          cookie: 'sid=00000000-0000-4000-8000-000000000001.forged',
        },
      },
    ]);

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(findFirst).not.toHaveBeenCalled();
  });
});

describe('RolesGuard', () => {
  it('rejects a customer from manager-only routes with HTTP 403', () => {
    const handler = () => undefined;
    Reflect.defineMetadata(ROLES_KEY, ['MANAGER'], handler);
    const guard = new RolesGuard(new Reflector());
    const context = new ExecutionContextHost(
      [{ user: { role: 'CLIENT' as const } }],
      class {},
      handler,
    );

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});

describe('validateEnvironment', () => {
  it('requires an explicitly configured cookie secret in production', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://app:secret@localhost:5432/app',
      }),
    ).toThrow('COOKIE_SECRET must be set in production');
  });
});

describe('AuthService', () => {
  it('disables fake login in production before looking up a profile', async () => {
    const findUnique = vi.fn();
    const prisma = {
      profile: { findUnique },
    } as unknown as PrismaService;
    const environment = validateEnvironment({
      NODE_ENV: 'production',
      COOKIE_SECRET: 'production-cookie-secret-should-be-random',
      DATABASE_URL: 'postgresql://app:secret@localhost:5432/app',
    });
    const audit = { record: vi.fn() } as never;
    const service = new AuthService(prisma, audit, environment);

    await expect(
      service.fakeLogin('00000000-0000-4000-8000-000000000001'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(findUnique).not.toHaveBeenCalled();
  });
});
