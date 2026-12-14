import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class OrdersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string) {
    return this.prisma.order.findUnique({
      where: { id },
      include: {
        items: {
          orderBy: { id: 'asc' },
          include: {
            certificate: {
              select: { code: true, activatedAt: true },
            },
          },
        },
      },
    });
  }

  async findByCertificateCode(code: string) {
    const certificate = await this.prisma.certificate.findUnique({
      where: { code },
      select: { orderItem: { select: { orderId: true } } },
    });
    if (!certificate) return null;
    return this.findById(certificate.orderItem.orderId);
  }
}
