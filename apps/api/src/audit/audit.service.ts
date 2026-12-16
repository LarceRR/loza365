import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { requestContext } from '../common/request-context.js';

@Injectable()
export class AuditService {
  record(
    tx: Prisma.TransactionClient,
    event: {
      actorId: string;
      action: string;
      entity: string;
      entityId: string;
      outcome: 'SUCCESS' | 'FAILURE';
      details?: Prisma.InputJsonValue;
    },
  ) {
    return tx.auditLog.create({
      data: {
        actorId: event.actorId,
        action: event.action,
        entity: event.entity,
        entityId: event.entityId,
        outcome: event.outcome,
        requestId: requestContext.getRequestId(),
        details: event.details ?? {},
      },
    });
  }
}
