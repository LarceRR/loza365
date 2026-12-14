import { Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PolicyService } from '../policy/policy.service.js';
import { OrdersRepository } from './orders.repository.js';

export const ORDER_NOT_FOUND_OR_FORBIDDEN = 'NOT_FOUND_OR_FORBIDDEN' as const;

export type OrderStatusResult =
  | {
      orderId: string;
      status: string;
      paymentStatus: string;
      items: {
        certificateCode: string | null;
        type: 'SELF' | 'GIFT';
        activated: boolean;
      }[];
    }
  | { error: typeof ORDER_NOT_FOUND_OR_FORBIDDEN };

@Injectable()
export class OrdersService {
  constructor(
    private readonly orders: OrdersRepository,
    private readonly policy: PolicyService,
  ) {}

  async getStatus(
    profile: Pick<AuthenticatedUser, 'profileId' | 'role'>,
    lookup: { orderNumber?: string; certificateNumber?: string },
  ): Promise<OrderStatusResult> {
    if (Boolean(lookup.orderNumber) === Boolean(lookup.certificateNumber)) {
      return { error: ORDER_NOT_FOUND_OR_FORBIDDEN };
    }

    const order = lookup.orderNumber
      ? await this.orders.findById(lookup.orderNumber)
      : await this.orders.findByCertificateCode(lookup.certificateNumber!);

    if (!order || !this.policy.canViewOrder(profile, order).allowed) {
      return { error: ORDER_NOT_FOUND_OR_FORBIDDEN };
    }

    return {
      orderId: order.id,
      status: order.status,
      paymentStatus: order.paymentStatus,
      items: order.items.map((item) => ({
        certificateCode: item.certificate?.code ?? null,
        type: item.type,
        activated:
          item.certificate !== null && item.certificate.activatedAt !== null,
      })),
    };
  }
}
