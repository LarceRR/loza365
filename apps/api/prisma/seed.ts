import { randomBytes, scryptSync } from 'node:crypto';
import { PrismaClient, type MessageRole, type Prisma } from '@prisma/client';
import { validateEnvironment } from '../src/config/env.js';
import {
  deriveTicketDedupKey,
  deriveTicketNumber,
  loadDemoData,
} from './demo-mapper.js';

const environment = validateEnvironment();
const databaseUrl = new URL(environment.DATABASE_URL);
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
if (environment.NODE_ENV === 'production') {
  throw new Error('Demo seeding is not allowed in production');
}
if (!localHosts.has(databaseUrl.hostname)) {
  throw new Error(
    'Demo seeding is allowed only for a local development database',
  );
}

const prisma = new PrismaClient({
  datasources: { db: { url: environment.DATABASE_URL } },
});
const fixedNow = new Date(environment.FIXED_NOW);

function hashDemoPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function toDate(value: string | null): Date | null {
  return value === null ? null : new Date(value);
}

try {
  const demo = await loadDemoData(fixedNow);
  const passwordHash = hashDemoPassword(environment.DEMO_PASSWORD);
  const profileRoles = new Map(demo.profiles.map(({ id, role }) => [id, role]));
  const conversationProfiles = new Map(
    demo.conversations.map(({ id, profileId }) => [id, profileId]),
  );

  await prisma.$transaction(async (transaction: Prisma.TransactionClient) => {
    await transaction.ticket.deleteMany();
    await transaction.message.deleteMany();
    await transaction.conversation.deleteMany();
    await transaction.knowledgeBase.deleteMany();
    await transaction.deliveryAttempt.deleteMany();
    await transaction.delivery.deleteMany();
    await transaction.photo.deleteMany();
    await transaction.nameplate.deleteMany();
    await transaction.vineAssignment.deleteMany();
    await transaction.vine.deleteMany();
    await transaction.ownership.deleteMany();
    await transaction.certificate.deleteMany();
    await transaction.orderItem.deleteMany();
    await transaction.order.deleteMany();
    await transaction.telegramConnection.deleteMany();
    await transaction.session.deleteMany();
    await transaction.profile.deleteMany();

    await transaction.profile.createMany({
      data: demo.profiles.map((profile) => ({
        ...profile,
        loginEmail: profile.loginEmail.toLocaleLowerCase('en-US'),
        passwordHash,
      })),
    });

    await transaction.telegramConnection.createMany({
      data: demo.telegramConnections.map((connection) => ({
        ...connection,
        connectedAt: new Date(connection.connectedAt),
        disconnectedAt: toDate(connection.disconnectedAt),
      })),
    });

    await transaction.order.createMany({
      data: demo.orders.map((order) => ({
        ...order,
        createdAt: new Date(order.createdAt),
      })),
    });

    await transaction.orderItem.createMany({
      data: demo.orderItems.map(({ package: packageName, ...item }) => ({
        ...item,
        packageName,
      })),
    });

    await transaction.certificate.createMany({
      data: demo.certificates.map((certificate) => ({
        ...certificate,
        activatedAt: toDate(certificate.activatedAt),
      })),
    });

    await transaction.ownership.createMany({
      data: demo.ownerships.map((ownership) => ({
        ...ownership,
        fromAt: new Date(ownership.fromAt),
        untilAt: toDate(ownership.untilAt),
      })),
    });

    await transaction.vine.createMany({ data: demo.vines });

    await transaction.vineAssignment.createMany({
      data: demo.vineAssignments.map((assignment) => ({
        ...assignment,
        fromAt: new Date(assignment.fromAt),
        untilAt: toDate(assignment.untilAt),
      })),
    });

    await transaction.nameplate.createMany({
      data: demo.nameplates.map((nameplate) => ({
        ...nameplate,
        manufacturedAt: toDate(nameplate.manufacturedAt),
        installedAt: toDate(nameplate.installedAt),
      })),
    });

    await transaction.photo.createMany({
      data: demo.photos.map((photo) => ({
        ...photo,
        capturedAt: new Date(photo.capturedAt),
        scheduledPublicationAt: toDate(photo.scheduledPublicationAt),
      })),
    });

    await transaction.delivery.createMany({
      data: demo.deliveries.map((delivery) => ({
        ...delivery,
        nextAttemptAt: toDate(delivery.nextAttemptAt),
        revokedAt: toDate(delivery.revokedAt),
      })),
    });

    await transaction.deliveryAttempt.createMany({
      data: demo.deliveryAttempts.map((attempt) => ({
        ...attempt,
        at: new Date(attempt.at),
      })),
    });

    await transaction.knowledgeBase.createMany({
      data: demo.knowledgeBase,
    });

    await transaction.conversation.createMany({
      data: demo.conversations.map((conversation) => ({
        ...conversation,
        assignedManagerId: conversation.assignedManagerId ?? null,
      })),
    });

    await transaction.message.createMany({
      data: demo.messages.map((message) => {
        const role: MessageRole =
          message.senderId === null
            ? 'ASSISTANT'
            : profileRoles.get(message.senderId) === 'MANAGER'
              ? 'MANAGER'
              : 'USER';

        return {
          ...message,
          role,
          sentAt: new Date(message.sentAt),
        };
      }),
    });

    await transaction.ticket.createMany({
      data: demo.tickets.map((ticket) => {
        const profileId = conversationProfiles.get(ticket.conversationId);
        if (!profileId) {
          throw new Error(
            `Validated ticket ${ticket.id} has no conversation profile`,
          );
        }

        return {
          ...ticket,
          number: deriveTicketNumber(ticket.id),
          createdAt: new Date(ticket.createdAt),
          dedupKey: deriveTicketDedupKey(
            profileId,
            ticket.summary,
            ticket.conversationId,
          ),
        };
      }),
    });
    await transaction.$executeRaw`
      SELECT setval(
        pg_get_serial_sequence('"tickets"', 'number'),
        COALESCE((SELECT MAX("number") FROM "tickets"), 1),
        EXISTS(SELECT 1 FROM "tickets")
      )
    `;
  });
} finally {
  await prisma.$disconnect();
}
