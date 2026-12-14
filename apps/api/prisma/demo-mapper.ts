import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoSchema, type DemoData } from './demo.schema.js';

const demoFile = fileURLToPath(new URL('../demo.json', import.meta.url));

function assertUnique(values: string[], label: string): void {
  if (new Set(values).size !== values.length) {
    throw new Error(`demo.json contains duplicate ${label}`);
  }
}

function assertReferences(
  references: string[],
  ids: Set<string>,
  label: string,
): void {
  const missing = references.find((id) => !ids.has(id));
  if (missing)
    throw new Error(`demo.json ${label} references missing id ${missing}`);
}

function assertIntervals<
  T extends { id: string; fromAt: string; untilAt: string | null },
>(
  records: T[],
  groupBy: (record: T) => string,
  now: Date,
  label: string,
): void {
  const groups = new Map<string, T[]>();
  for (const record of records) {
    if (record.untilAt && new Date(record.untilAt) <= new Date(record.fromAt)) {
      throw new Error(
        `demo.json ${label} ${record.id} has an invalid interval`,
      );
    }
    const key = groupBy(record);
    groups.set(key, [...(groups.get(key) ?? []), record]);
  }

  for (const [key, items] of groups) {
    const activeCount = items.filter(
      ({ fromAt, untilAt }) =>
        new Date(fromAt) <= now &&
        (untilAt === null || new Date(untilAt) > now),
    ).length;
    if (activeCount > 1) {
      throw new Error(`demo.json has multiple active ${label} for ${key}`);
    }
  }
}

export function parseDemoData(value: unknown, fixedNow?: Date): DemoData {
  const data = demoSchema.parse(value);
  const now = fixedNow ?? new Date(data.meta.asOf);

  for (const [name, records] of Object.entries(data)) {
    if (Array.isArray(records) && records.every((record) => 'id' in record)) {
      assertUnique(
        records.map((record) => record.id),
        `${name}.id`,
      );
    }
  }

  assertUnique(
    data.profiles.map(({ loginEmail }) =>
      loginEmail.toLocaleLowerCase('en-US'),
    ),
    'profiles.loginEmail',
  );
  assertUnique(
    data.certificates.map(({ code }) => code),
    'certificates.code',
  );
  assertUnique(
    data.certificates.map(({ orderItemId }) => orderItemId),
    'certificates.orderItemId',
  );
  assertUnique(
    data.tickets.map(({ id }) => deriveTicketNumber(id).toString()),
    'tickets.number',
  );

  const ids = {
    profiles: new Set(data.profiles.map(({ id }) => id)),
    orders: new Set(data.orders.map(({ id }) => id)),
    orderItems: new Set(data.orderItems.map(({ id }) => id)),
    certificates: new Set(data.certificates.map(({ id }) => id)),
    vines: new Set(data.vines.map(({ id }) => id)),
    vineAssignments: new Set(data.vineAssignments.map(({ id }) => id)),
    photos: new Set(data.photos.map(({ id }) => id)),
    deliveries: new Set(data.deliveries.map(({ id }) => id)),
    conversations: new Set(data.conversations.map(({ id }) => id)),
  };

  assertReferences(
    data.telegramConnections.map(({ profileId }) => profileId),
    ids.profiles,
    'telegramConnections.profileId',
  );
  assertReferences(
    data.orders.map(({ buyerId }) => buyerId),
    ids.profiles,
    'orders.buyerId',
  );
  assertReferences(
    data.orderItems.map(({ orderId }) => orderId),
    ids.orders,
    'orderItems.orderId',
  );
  assertReferences(
    data.certificates.map(({ orderItemId }) => orderItemId),
    ids.orderItems,
    'certificates.orderItemId',
  );
  assertReferences(
    data.ownerships.map(({ certificateId }) => certificateId),
    ids.certificates,
    'ownerships.certificateId',
  );
  assertReferences(
    data.ownerships.map(({ profileId }) => profileId),
    ids.profiles,
    'ownerships.profileId',
  );
  assertReferences(
    data.vineAssignments.map(({ certificateId }) => certificateId),
    ids.certificates,
    'vineAssignments.certificateId',
  );
  assertReferences(
    data.vineAssignments.map(({ vineId }) => vineId),
    ids.vines,
    'vineAssignments.vineId',
  );
  assertReferences(
    data.nameplates.map(({ certificateId }) => certificateId),
    ids.certificates,
    'nameplates.certificateId',
  );
  assertReferences(
    data.photos.map(({ assignmentId }) => assignmentId),
    ids.vineAssignments,
    'photos.assignmentId',
  );
  assertReferences(
    data.deliveries.map(({ photoId }) => photoId),
    ids.photos,
    'deliveries.photoId',
  );
  assertReferences(
    data.deliveries.map(({ recipientId }) => recipientId),
    ids.profiles,
    'deliveries.recipientId',
  );
  assertReferences(
    data.deliveryAttempts.map(({ deliveryId }) => deliveryId),
    ids.deliveries,
    'deliveryAttempts.deliveryId',
  );
  assertReferences(
    data.conversations.map(({ profileId }) => profileId),
    ids.profiles,
    'conversations.profileId',
  );
  assertReferences(
    data.conversations.flatMap(({ assignedManagerId }) =>
      assignedManagerId ? [assignedManagerId] : [],
    ),
    ids.profiles,
    'conversations.assignedManagerId',
  );
  assertReferences(
    data.messages.map(({ conversationId }) => conversationId),
    ids.conversations,
    'messages.conversationId',
  );
  assertReferences(
    data.messages.flatMap(({ senderId }) => (senderId ? [senderId] : [])),
    ids.profiles,
    'messages.senderId',
  );
  assertReferences(
    data.tickets.map(({ conversationId }) => conversationId),
    ids.conversations,
    'tickets.conversationId',
  );
  assertReferences(
    data.tickets.flatMap(({ assignedTo }) => (assignedTo ? [assignedTo] : [])),
    ids.profiles,
    'tickets.assignedTo',
  );
  const conversationProfiles = new Map(
    data.conversations.map(({ id, profileId }) => [id, profileId]),
  );
  assertUnique(
    data.tickets.map(({ conversationId, summary }) => {
      const profileId = conversationProfiles.get(conversationId);
      if (!profileId) {
        throw new Error(
          `demo.json tickets reference missing conversation ${conversationId}`,
        );
      }
      return deriveTicketDedupKey(profileId, summary, conversationId);
    }),
    'active tickets.dedupKey',
  );

  assertIntervals(
    data.ownerships,
    ({ certificateId }) => certificateId,
    now,
    'ownerships',
  );
  assertIntervals(
    data.vineAssignments,
    ({ certificateId }) => certificateId,
    now,
    'vineAssignments',
  );

  const activeConnections = data.telegramConnections.filter(
    ({ disconnectedAt }) => disconnectedAt === null,
  );
  assertUnique(
    activeConnections.map(({ profileId }) => profileId),
    'active telegramConnections.profileId',
  );

  return data;
}

export async function loadDemoData(
  fixedNow?: Date,
  filePath = demoFile,
): Promise<DemoData> {
  const contents = await readFile(resolve(filePath), 'utf8');
  return parseDemoData(JSON.parse(contents) as unknown, fixedNow);
}

export function deriveTicketDedupKey(
  profileId: string,
  reason: string,
  entityId: string,
): string {
  return createHash('sha256')
    .update(
      `${profileId}\0${reason.trim().toLocaleLowerCase('ru-RU')}\0${entityId}`,
    )
    .digest('hex');
}

export function deriveTicketNumber(id: string): number {
  const suffix = id.match(/(\d+)$/)?.[1];
  const number = Number(suffix);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error(`Cannot derive a ticket number from ${id}`);
  }
  return number;
}
