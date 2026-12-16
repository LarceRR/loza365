import { describe, expect, it, vi } from 'vitest';
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import { EmailChangeService } from './email-change.service.js';

function passwordHash(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
}

function createHarness() {
  const state = {
    profile: { id: 'U1', loginEmail: 'old@example.test', passwordHash: passwordHash('demo-password'), revision: 1 },
    request: null as Record<string, any> | null,
    mail: null as Record<string, any> | null,
    audit: [] as Record<string, any>[],
  };
  const tx = {
    emailChangeRequest: {
      create: vi.fn(async ({ data }: any) => { const createdAt = new Date(); state.request = { ...data, status: 'STARTED', createdAt, passwordVerifiedAt: null, tokenHash: null }; return { id: data.id, status: 'STARTED', createdAt }; }),
      findFirst: vi.fn(async ({ where }: any) => state.request && state.request.id === where.id && state.request.profileId === where.profileId ? state.request : null),
      findUnique: vi.fn(async ({ where }: any) => state.request && state.request.tokenHash === where.tokenHash ? state.request : null),
      update: vi.fn(async ({ where, data }: any) => { if (!state.request || state.request.id !== where.id) throw new Error('not found'); Object.assign(state.request, data); return state.request; }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        if (!state.request || state.request.id !== where.id || state.request.status !== where.status || state.request.tokenHash !== where.tokenHash || (where.expiresAt?.gt && state.request.expiresAt <= where.expiresAt.gt)) return { count: 0 };
        Object.assign(state.request, data); return { count: 1 };
      }),
    },
    profile: {
      findUnique: vi.fn(async ({ where }: any) => where.id ? state.profile.id === where.id ? state.profile : null : state.profile.loginEmail === where.loginEmail ? state.profile : null),
      findFirst: vi.fn(async ({ where }: any) => state.profile.loginEmail === where.loginEmail && state.profile.id !== where.NOT.id ? state.profile : null),
      update: vi.fn(async ({ data }: any) => { const next = { ...data }; if (next.revision?.increment) { state.profile.revision += next.revision.increment; delete next.revision; } Object.assign(state.profile, next); return state.profile; }),
    },
    devMail: {
      create: vi.fn(async ({ data }: any) => { state.mail = data; return data; }),
      findMany: vi.fn(async () => state.mail ? [state.mail] : []),
      deleteMany: vi.fn(async () => { state.mail = null; return { count: 1 }; }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        if (!state.mail || state.mail.requestId !== where.requestId) return { count: 0 };
        Object.assign(state.mail, data);
        return { count: 1 };
      }),
    },
    auditLog: { create: vi.fn(async ({ data }: any) => { state.audit.push(data); return data; }) },
  };
  const prisma = {
    profile: tx.profile,
    emailChangeRequest: tx.emailChangeRequest,
    devMail: tx.devMail,
    $transaction: vi.fn(async (callback: any) => callback(tx)),
  };
  const audit = { record: vi.fn(async (transaction: any, event: any) => transaction.auditLog.create({ data: event })) };
  return { service: new EmailChangeService(prisma as any, audit as any), state, tx };
}

describe('EmailChangeService', () => {
  it('keeps the old address until a one-time confirmation succeeds', async () => {
    const { service, state } = createHarness();
    const started = await service.start('U1');
    await service.verifyPassword('U1', started.requestId, 'demo-password');
    await service.submitNewEmail('U1', started.requestId, ' NEW@example.test ');
    expect(state.profile.loginEmail).toBe('old@example.test');
    expect(state.request?.newEmail).toBe('new@example.test');
    expect(state.request?.status).toBe('PENDING');
    expect(state.request?.tokenHash).toBe(createHash('sha256').update(new URLSearchParams(state.mail!.confirmationUrl.split('?')[1]).get('token')!).digest('hex'));
    const token = new URLSearchParams(state.mail!.confirmationUrl.split('?')[1]).get('token')!;
    await expect(service.confirm(token)).resolves.toEqual({ changed: true });
    expect(state.profile.loginEmail).toBe('new@example.test');
    expect(state.profile.revision).toBe(2);
    await expect(service.confirm(token)).rejects.toMatchObject({ status: 410 });
  });

  it('rejects a wrong password and does not progress the request', async () => {
    const { service, state } = createHarness();
    const started = await service.start('U1');
    await expect(service.verifyPassword('U1', started.requestId, 'wrong-password')).rejects.toMatchObject({ status: 400 });
    expect(state.request?.passwordVerifiedAt).toBeNull();
    expect(state.request?.status).toBe('STARTED');
  });

  it('does not expose another profile request', async () => {
    const { service } = createHarness();
    const started = await service.start('U1');
    await expect(service.get('U2', started.requestId)).rejects.toMatchObject({ status: 404 });
  });

  it('rejects an expired confirmation token', async () => {
    const { service, state } = createHarness();
    const started = await service.start('U1');
    await service.verifyPassword('U1', started.requestId, 'demo-password');
    await service.submitNewEmail('U1', started.requestId, 'new@example.test');
    const token = new URLSearchParams(state.mail!.confirmationUrl.split('?')[1]).get('token')!;
    state.request!.expiresAt = new Date(Date.now() - 1);
    await expect(service.confirm(token)).rejects.toMatchObject({ status: 410 });
    expect(state.profile.loginEmail).toBe('old@example.test');
    expect(state.request?.status).toBe('EXPIRED');
    expect(state.request?.tokenHash).toBeNull();
  });
});
