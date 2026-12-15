import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class PhotosRepository {
  constructor(private readonly prisma: PrismaService) {}

  findCertificateForAccess(code: string) {
    return this.prisma.certificate.findUnique({
      where: { code },
      select: {
        id: true,
        ownerships: {
          select: { profileId: true, fromAt: true, untilAt: true },
        },
      },
    });
  }

  findAssignmentsWithPhotos(certificateId: string, recipientId: string) {
    return this.prisma.vineAssignment.findMany({
      where: { certificateId },
      orderBy: { fromAt: 'desc' },
      select: {
        id: true,
        fromAt: true,
        untilAt: true,
        vine: {
          select: {
            variety: true,
            plot: true,
            row: true,
            bush: true,
          },
        },
        photos: {
          orderBy: { capturedAt: 'desc' },
          select: {
            id: true,
            stage: true,
            capturedAt: true,
            reviewStatus: true,
            scheduledPublicationAt: true,
            deliveries: {
              where: { recipientId },
              select: {
                channel: true,
                status: true,
                reason: true,
                nextAttemptAt: true,
                revokedAt: true,
                attempts: {
                  orderBy: { at: 'desc' },
                  take: 1,
                  select: { result: true, errorCode: true, at: true },
                },
              },
            },
          },
        },
      },
    });
  }

  async isTelegramConnected(profileId: string): Promise<boolean> {
    const connection = await this.prisma.telegramConnection.findFirst({
      where: { profileId, disconnectedAt: null },
      select: { id: true },
    });
    return connection !== null;
  }
}
