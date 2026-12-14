import { PrismaClient, ProfileRole } from '@prisma/client';

const prisma = new PrismaClient();

const profiles = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    role: ProfileRole.CUSTOMER,
    fullName: 'Анна Демонстрационная',
    email: 'anna@example.test',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    role: ProfileRole.MANAGER,
    fullName: 'Менеджер Демонстрационный',
    email: 'manager@example.test',
  },
];

try {
  await prisma.profile.createMany({
    data: profiles,
    skipDuplicates: true,
  });
} finally {
  await prisma.$disconnect();
}
