import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

const certificateSelect = {
  id: true,
  code: true,
  revision: true,
  recipientName: true,
  recipientNameMode: true,
  activatedAt: true,
  orderItem: {
    select: {
      type: true,
      order: { select: { id: true, buyerId: true } },
    },
  },
  ownerships: {
    select: { profileId: true, fromAt: true, untilAt: true },
  },
  nameplate: {
    select: { manufacturedAt: true, installedAt: true },
  },
  vineAssignments: {
    select: {
      fromAt: true,
      untilAt: true,
      vine: { select: { plot: true, row: true, bush: true } },
    },
  },
} satisfies Prisma.CertificateSelect;

@Injectable()
export class CertificatesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByCode(code: string) {
    return this.prisma.certificate.findUnique({
      where: { code },
      select: certificateSelect,
    });
  }

  findAccessibleByProfile(profileId: string) {
    return this.prisma.certificate.findMany({
      where: {
        OR: [
          { orderItem: { is: { order: { is: { buyerId: profileId } } } } },
          { ownerships: { some: { profileId } } },
        ],
      },
      select: certificateSelect,
      orderBy: { code: 'asc' },
    });
  }
}
