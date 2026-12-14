import { PrismaService } from '../prisma/prisma.service.js';
import { KnowledgeRepository } from './knowledge.repository.js';

describe('KnowledgeRepository', () => {
  it('searches published records using title and text only', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const prisma = {
      knowledgeBase: { findMany },
    } as unknown as PrismaService;
    const repository = new KnowledgeRepository(prisma);

    await repository.search(['публикация']);

    expect(findMany).toHaveBeenCalledWith({
      where: {
        status: 'PUBLISHED',
        OR: [
          { title: { contains: 'публикация', mode: 'insensitive' } },
          { text: { contains: 'публикация', mode: 'insensitive' } },
        ],
      },
      select: { id: true, title: true, text: true },
      orderBy: { title: 'asc' },
      take: 50,
    });
  });
});
