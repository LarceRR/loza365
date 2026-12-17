import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service.js';
import { CertificatesService } from '../certificates/certificates.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { PolicyService } from '../policy/policy.service.js';
import { ProfilesService } from '../profiles/profiles.service.js';
import { ChangeRequestsRepository } from './change-requests.repository.js';
import { ChangeProposalService } from './change-proposal.service.js';
import { ChangeRequestsService, normalizePersonName } from './change-requests.service.js';

describe('ChangeRequestsService', () => {
  const tx = {} as Prisma.TransactionClient;
  const user = { profileId: 'U1', role: 'CLIENT' as const, fullName: 'Иван Иванов' };
  const environment = { FIXED_NOW: '2026-12-14T12:00:00+03:00' };

  function createService(overrides: Record<string, unknown> = {}) {
    const repository = {
      transaction: vi.fn(async (callback: (tx: Prisma.TransactionClient) => unknown) => callback(tx)),
      findOwnedConversation: vi.fn().mockResolvedValue({ id: 'CHAT-1' }),
      cancelPending: vi.fn().mockResolvedValue([]),
      findBySourceTask: vi.fn().mockResolvedValue(null),
      createPending: vi.fn().mockResolvedValue({
        id: '00000000-0000-4000-8000-000000000001',
        expiresAt: new Date(Date.now() + 600_000),
      }),
      lockPendingAction: vi.fn().mockResolvedValue(null),
      lockProfile: vi.fn().mockResolvedValue(null),
      lockCertificate: vi.fn().mockResolvedValue(null),
      updateProfileName: vi.fn().mockResolvedValue({ count: 1 }),
      updateCertificateName: vi.fn().mockResolvedValue({ count: 1 }),
      readCurrentValue: vi.fn().mockResolvedValue('Пётр Петров'),
      updateAction: vi.fn(),
      updateConfirmationCard: vi.fn(),
      createSystemMessage: vi.fn(),
      ...overrides,
    };
    const profiles = {
      findById: vi.fn().mockResolvedValue({
        id: 'U1',
        fullName: 'Иван Иванов',
        role: 'CLIENT',
        revision: 1,
      }),
    };
    const certificates = { findForNameChange: vi.fn() };
    const jobs = { enqueueCertificatePdf: vi.fn(), markFailed: vi.fn() };
    const audit = { record: vi.fn() };
    const policy = new PolicyService();
    const proposals = new ChangeProposalService(
      repository as unknown as ChangeRequestsRepository,
      profiles as unknown as ProfilesService,
      certificates as unknown as CertificatesService,
      policy,
      audit as unknown as AuditService,
      environment as never,
    );
    const service = new ChangeRequestsService(
      proposals,
      repository as unknown as ChangeRequestsRepository,
      policy,
      jobs as unknown as JobsService,
      audit as unknown as AuditService,
      environment as never,
    );
    return { service, repository, profiles, certificates, jobs, audit };
  }

  it('normalizes whitespace and accepts Unicode names with hyphens or apostrophes', () => {
    expect(normalizePersonName('  Жанна   О’Коннор  ')).toBe('Жанна О’Коннор');
    expect(normalizePersonName('Анна-Мария')).toBe('Анна-Мария');
  });

  it('rejects digits, punctuation, and out-of-range names', () => {
    expect(normalizePersonName('Иван2')).toBeNull();
    expect(normalizePersonName('<admin>')).toBeNull();
    expect(normalizePersonName('А')).toBeNull();
    expect(normalizePersonName('А'.repeat(101))).toBeNull();
  });

  it('creates a profile-name proposal but does not mutate the profile', async () => {
    const { service, repository, profiles, audit } = createService();
    const result = await service.proposeProfileNameChange(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      { scope: 'full_name', fullName: '  Пётр   Петров  ' },
    );

    expect(result).toMatchObject({
      status: 'confirmation_required',
      actionId: '00000000-0000-4000-8000-000000000001',
      diff: {
        label: 'ФИО профиля',
        oldValue: 'Иван Иванов',
        newValue: 'Пётр Петров',
        pdfReissue: false,
      },
    });
    expect(repository.createPending).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        profileId: 'U1',
        entity: 'PROFILE',
        entityId: 'U1',
        field: 'PROFILE_FULL_NAME',
        oldValue: 'Иван Иванов',
        newValue: 'Пётр Петров',
        expectedVersion: 1,
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'CHANGE_PROPOSED',
        details: expect.objectContaining({ field: 'PROFILE_FULL_NAME' }),
      }),
    );
    expect(profiles.findById).toHaveBeenCalledWith('U1');
  });

  it('changes only the given name while preserving the other stored profile-name parts', async () => {
    const { service, repository, profiles } = createService();
    profiles.findById.mockResolvedValue({
      id: 'U1',
      fullName: 'Орлова Мария Петровна',
      role: 'CLIENT',
      revision: 4,
    });

    const result = await service.proposeProfileNameChange(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      { scope: 'given_name', givenName: 'Анжелика' },
    );

    expect(result).toMatchObject({
      status: 'confirmation_required',
      diff: {
        oldValue: 'Орлова Мария Петровна',
        newValue: 'Орлова Анжелика Петровна',
      },
    });
    expect(repository.createPending).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        oldValue: 'Орлова Мария Петровна',
        newValue: 'Орлова Анжелика Петровна',
        expectedVersion: 4,
      }),
    );
  });

  it('replaces the full profile name only for the explicit full-name operation', async () => {
    const { service, repository, profiles } = createService();
    profiles.findById.mockResolvedValue({
      id: 'U1',
      fullName: 'Орлова Мария Петровна',
      role: 'CLIENT',
      revision: 4,
    });

    const result = await service.proposeProfileNameChange(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      { scope: 'full_name', fullName: 'Соколова Анжелика Игоревна' },
    );

    expect(result).toMatchObject({
      status: 'confirmation_required',
      diff: {
        oldValue: 'Орлова Мария Петровна',
        newValue: 'Соколова Анжелика Игоревна',
      },
    });
    expect(repository.createPending).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        oldValue: 'Орлова Мария Петровна',
        newValue: 'Соколова Анжелика Игоревна',
      }),
    );
  });

  it('does not create a proposal if the stored profile-name format is ambiguous', async () => {
    const { service, repository, profiles } = createService();
    profiles.findById.mockResolvedValue({
      id: 'U1',
      fullName: 'Мария',
      role: 'CLIENT',
      revision: 4,
    });

    const result = await service.proposeProfileNameChange(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      { scope: 'given_name', givenName: 'Анжелика' },
    );

    expect(result).toMatchObject({
      status: 'rejected',
      code: 'PROFILE_NAME_UNRECOGNIZED',
    });
    expect(repository.transaction).not.toHaveBeenCalled();
    expect(repository.createPending).not.toHaveBeenCalled();
  });

  it('reuses the same change proposal when an assistant task is retried', async () => {
    const existing = {
      id: '00000000-0000-4000-8000-000000000001',
      profileId: 'U1',
      conversationId: 'CHAT-1',
      entity: 'PROFILE',
      entityId: 'U1',
      field: 'PROFILE_FULL_NAME',
      oldValue: 'Иван Иванов',
      newValue: 'Пётр Петров',
      expectedVersion: 1,
      expiresAt: new Date(Date.now() + 600_000),
    };
    const { service, repository, audit } = createService({
      findBySourceTask: vi.fn().mockResolvedValue(existing),
    });

    const result = await service.proposeProfileNameChange(
      {
        profileId: 'U1',
        conversationId: 'CHAT-1',
        assistantTaskId: '00000000-0000-4000-8000-000000000002',
      },
      { scope: 'full_name', fullName: 'Пётр Петров' },
    );

    expect(result).toMatchObject({
      status: 'confirmation_required',
      actionId: existing.id,
    });
    expect(repository.cancelPending).not.toHaveBeenCalled();
    expect(repository.createPending).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('supersedes a previous pending change even when it belongs to an older conversation', async () => {
    const previousActionId = '00000000-0000-4000-8000-000000000009';
    const { service, repository, audit } = createService({
      cancelPending: vi.fn().mockResolvedValue([
        { id: previousActionId, conversationId: 'CHAT-OLD' },
      ]),
    });

    await service.proposeProfileNameChange(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      { scope: 'full_name', fullName: 'Пётр Петров' },
    );

    expect(repository.updateConfirmationCard).toHaveBeenCalledWith(
      tx,
      'CHAT-OLD',
      previousActionId,
      'CANCELLED',
    );
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ action: 'CHANGE_SUPERSEDED' }),
    );
  });

  it('does not persist an invalid name proposal', async () => {
    const { service, repository } = createService();
    const result = await service.proposeProfileNameChange(
      { profileId: 'U1', conversationId: 'CHAT-1' },
      { scope: 'given_name', givenName: 'Иван 123' },
    );

    expect(result).toMatchObject({ status: 'rejected', code: 'INVALID_NAME' });
    expect(repository.transaction).not.toHaveBeenCalled();
    expect(repository.createPending).not.toHaveBeenCalled();
  });

  it('does not confirm an action belonging to another profile', async () => {
    const { service, repository } = createService();
    await expect(
      service.confirm(user, '00000000-0000-4000-8000-000000000001'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.lockPendingAction).toHaveBeenCalledWith(
      tx,
      '00000000-0000-4000-8000-000000000001',
      'U1',
    );
  });

  it('returns the saved result on repeated confirmation without another write', async () => {
    const savedResult = {
      changed: ['ФИО профиля изменено на «Пётр Петров».'],
      pending: [],
      jobId: null,
    };
    const action = {
      id: '00000000-0000-4000-8000-000000000001',
      profileId: 'U1',
      conversationId: 'CHAT-1',
      entity: 'PROFILE',
      entityId: 'U1',
      field: 'PROFILE_FULL_NAME',
      oldValue: 'Иван Иванов',
      newValue: 'Пётр Петров',
      expectedVersion: 1,
      status: 'CONFIRMED',
      expiresAt: new Date(Date.now() + 600_000),
      result: savedResult,
    };
    const { service, repository, jobs, audit } = createService({
      lockPendingAction: vi.fn().mockResolvedValue(action),
    });

    await expect(service.confirm(user, action.id)).resolves.toEqual(savedResult);
    expect(repository.updateAction).not.toHaveBeenCalled();
    expect(jobs.enqueueCertificatePdf).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('updates only the selected profile name after a valid confirmation', async () => {
    const action = {
      id: '00000000-0000-4000-8000-000000000002',
      profileId: 'U1',
      conversationId: 'CHAT-1',
      entity: 'PROFILE',
      entityId: 'U1',
      field: 'PROFILE_FULL_NAME',
      oldValue: 'Иван Иванов',
      newValue: 'Пётр Петров',
      expectedVersion: 1,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 60_000),
      result: null,
    };
    const { service, repository } = createService({
      lockPendingAction: vi.fn().mockResolvedValue(action),
      lockProfile: vi.fn().mockResolvedValue({
        id: 'U1',
        fullName: 'Иван Иванов',
        revision: 1,
        role: 'CLIENT',
      }),
      readCurrentValue: vi.fn().mockResolvedValue('Пётр Петров'),
    });

    await expect(service.confirm(user, action.id)).resolves.toMatchObject({
      changed: ['ФИО профиля изменено на «Пётр Петров».'],
      pending: [],
      jobId: null,
    });
    expect(repository.updateProfileName).toHaveBeenCalledWith(tx, {
      id: 'U1',
      revision: 1,
      oldValue: 'Иван Иванов',
      newValue: 'Пётр Петров',
    });
    expect(repository.updateCertificateName).not.toHaveBeenCalled();
  });

  it('rejects a stale profile revision without writing the new name', async () => {
    const action = {
      id: '00000000-0000-4000-8000-000000000003',
      profileId: 'U1',
      conversationId: 'CHAT-1',
      entity: 'PROFILE',
      entityId: 'U1',
      field: 'PROFILE_FULL_NAME',
      oldValue: 'Иван Иванов',
      newValue: 'Пётр Петров',
      expectedVersion: 1,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 60_000),
      result: null,
    };
    const { service, repository } = createService({
      lockPendingAction: vi.fn().mockResolvedValue(action),
      lockProfile: vi.fn().mockResolvedValue({
        id: 'U1',
        fullName: 'Иван Иванов',
        revision: 2,
        role: 'CLIENT',
      }),
    });

    await expect(service.confirm(user, action.id)).rejects.toBeInstanceOf(ConflictException);
    expect(repository.updateProfileName).not.toHaveBeenCalled();
    expect(repository.updateAction).toHaveBeenCalledWith(
      tx,
      action.id,
      { status: 'FAILED' },
    );
  });

  it('cancels a pending proposal without writing profile or certificate data', async () => {
    const action = {
      id: '00000000-0000-4000-8000-000000000004',
      profileId: 'U1',
      conversationId: 'CHAT-1',
      entity: 'PROFILE',
      entityId: 'U1',
      field: 'PROFILE_FULL_NAME',
      status: 'PENDING',
    };
    const { service, repository, jobs } = createService({
      lockPendingAction: vi.fn().mockResolvedValue(action),
    });

    await expect(service.cancel(user, action.id)).resolves.toEqual({ cancelled: true });
    expect(repository.updateAction).toHaveBeenCalledWith(
      tx,
      action.id,
      { status: 'CANCELLED' },
    );
    expect(repository.updateProfileName).not.toHaveBeenCalled();
    expect(repository.updateCertificateName).not.toHaveBeenCalled();
    expect(jobs.enqueueCertificatePdf).not.toHaveBeenCalled();
  });

  it('rejects confirmation after cancellation', async () => {
    const action = {
      id: '00000000-0000-4000-8000-000000000001',
      status: 'CANCELLED',
      result: null,
    };
    const { service } = createService({
      lockPendingAction: vi.fn().mockResolvedValue(action),
    });
    await expect(
      service.confirm(user, action.id),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
