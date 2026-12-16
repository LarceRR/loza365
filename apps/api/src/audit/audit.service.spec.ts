import { describe, expect, it, vi } from 'vitest';
import { AuditService } from './audit.service.js';
import { requestContext } from '../common/request-context.js';

describe('AuditService request correlation', () => {
  it('stores the active request id without copying personal data', async () => {
    const create = vi.fn(async ({ data }: any) => data);
    const service = new AuditService();
    const tx = { auditLog: { create } } as any;
    await requestContext.run('req-123', () => service.record(tx, {
      actorId: 'U1',
      action: 'ASSISTANT_TOOL_CALL',
      entity: 'CONVERSATION',
      entityId: 'CHAT-1',
      outcome: 'SUCCESS',
      details: { toolName: 'get_certificate', code: 'EXECUTED' },
    }));
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ requestId: 'req-123' }) });
    expect(JSON.stringify(create.mock.calls[0]?.[0].data)).not.toMatch(/@|password|token/i);
  });
});
