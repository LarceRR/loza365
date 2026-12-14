import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class KnowledgeRepository {
  constructor(private readonly prisma: PrismaService) {}

  search(tokens: string[]) {
    const conditions: Prisma.KnowledgeBaseWhereInput[] = tokens.flatMap(
      (token) => [
        { title: { contains: token, mode: 'insensitive' } },
        { text: { contains: token, mode: 'insensitive' } },
      ],
    );

    return this.prisma.knowledgeBase.findMany({
      where: { status: 'PUBLISHED', OR: conditions },
      select: { id: true, title: true, text: true },
      orderBy: { title: 'asc' },
      take: 50,
    });
  }
}
