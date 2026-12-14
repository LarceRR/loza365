import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class ProfilesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string) {
    return this.prisma.profile.findUnique({
      where: { id },
      select: { id: true, fullName: true, role: true, revision: true },
    });
  }
}
