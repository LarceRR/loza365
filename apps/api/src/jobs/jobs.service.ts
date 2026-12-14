import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

@Injectable()
export class JobsService {
  enqueueCertificatePdf(
    tx: Prisma.TransactionClient,
    input: { pendingActionId: string; certificateId: string; certificateCode: string },
  ) {
    return tx.job.create({
      data: {
        pendingActionId: input.pendingActionId,
        type: 'REGENERATE_CERTIFICATE_PDF',
        status: 'QUEUED',
        payload: {
          certificateId: input.certificateId,
          certificateCode: input.certificateCode,
        },
      },
      select: { id: true },
    });
  }

  markFailed(tx: Prisma.TransactionClient, id: string, errorCode: string) {
    return tx.job.update({
      where: { id },
      data: { status: 'FAILED', errorCode },
    });
  }
}
