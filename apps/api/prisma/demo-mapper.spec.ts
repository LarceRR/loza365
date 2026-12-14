import {
  deriveTicketDedupKey,
  deriveTicketNumber,
  loadDemoData,
  parseDemoData,
} from './demo-mapper.js';

describe('demo mapper validation', () => {
  it('loads the complete v2 fixture and preserves its declared snapshot', async () => {
    const data = await loadDemoData();

    expect(data.meta.schemaVersion).toBe(2);
    expect(data.meta.asOf).toBe('2026-12-14T12:00:00+03:00');
    expect(data.profiles).toHaveLength(12);
    expect(data.orders).toHaveLength(15);
    expect(data.orderItems).toHaveLength(18);
    expect(data.certificates).toHaveLength(17);
    expect(data.photos).toHaveLength(14);
    expect(data.deliveries).toHaveLength(28);
    expect(data.deliveryAttempts).toHaveLength(21);
    expect(data.knowledgeBase).toHaveLength(10);
    expect(data.conversations).toHaveLength(2);
    expect(data.messages).toHaveLength(3);
    expect(data.tickets).toHaveLength(2);

    const rejectedPhoto = data.photos.find(({ id }) => id === 'P9');
    const p9Deliveries = data.deliveries.filter(
      ({ photoId }) => photoId === rejectedPhoto?.id,
    );
    expect(rejectedPhoto?.reviewStatus).toBe('REJECTED');
    expect(p9Deliveries.map(({ status }) => status)).toContain('VISIBLE');
    expect(data.knowledgeBase.find(({ id }) => id === 'KB-08')?.status).toBe(
      'PUBLISHED',
    );
    expect(data.knowledgeBase.find(({ id }) => id === 'KB-10')?.status).toBe(
      'ARCHIVED',
    );
  });

  it('rejects duplicate login emails and invalid foreign keys', async () => {
    const data = await loadDemoData();
    const duplicateEmail = JSON.parse(JSON.stringify(data)) as typeof data;
    duplicateEmail.profiles[1].loginEmail =
      duplicateEmail.profiles[0].loginEmail;
    expect(() => parseDemoData(duplicateEmail)).toThrow(
      'duplicate profiles.loginEmail',
    );

    const brokenReference = JSON.parse(JSON.stringify(data)) as typeof data;
    brokenReference.orders[0].buyerId = 'MISSING';
    expect(() => parseDemoData(brokenReference)).toThrow(
      'orders.buyerId references missing id MISSING',
    );
  });

  it('rejects more than one effective owner or vine assignment', async () => {
    const data = await loadDemoData();
    const duplicateOwner = JSON.parse(JSON.stringify(data)) as typeof data;
    duplicateOwner.ownerships.push({
      ...duplicateOwner.ownerships[0],
      id: 'H-duplicate',
      profileId: 'U3',
    });
    expect(() => parseDemoData(duplicateOwner)).toThrow(
      'multiple active ownerships for C1',
    );

    const duplicateAssignment = JSON.parse(JSON.stringify(data)) as typeof data;
    duplicateAssignment.vineAssignments.push({
      ...duplicateAssignment.vineAssignments[0],
      id: 'A-duplicate',
    });
    expect(() => parseDemoData(duplicateAssignment)).toThrow(
      'multiple active vineAssignments for C1',
    );
  });

  it('derives stable ticket numbers and deduplication keys from fixture data', async () => {
    const data = await loadDemoData();
    expect(data.tickets.map(({ id }) => deriveTicketNumber(id))).toEqual([
      51, 52,
    ]);

    const dedupKey = deriveTicketDedupKey(
      'U6',
      'Сбой отправки фото в Telegram',
      'CHAT-51',
    );
    expect(
      deriveTicketDedupKey('U6', '  СБОЙ ОТПРАВКИ ФОТО В TELEGRAM ', 'CHAT-51'),
    ).toBe(dedupKey);
    expect(deriveTicketDedupKey('U5', 'Сбой', 'CHAT-51')).not.toBe(dedupKey);
  });
});
