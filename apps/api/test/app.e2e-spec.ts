import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { AuthModule } from './../src/auth/auth.module.js';
import { Roles } from './../src/auth/roles.decorator.js';
import { RolesGuard } from './../src/auth/roles.guard.js';
import { SessionGuard } from './../src/auth/session.guard.js';
import { ConversationsRepository } from './../src/conversations/conversations.repository.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

@Controller('__test/manager')
@UseGuards(SessionGuard, RolesGuard)
@Roles('MANAGER')
class ManagerGuardTestController {
  @Get()
  access() {
    return { allowed: true };
  }
}

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  let createdSessionIds: string[];
  let createdProfileIds: string[];

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
      controllers: [ManagerGuardTestController],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    createdSessionIds = [];
    createdProfileIds = ['TEST-E2E-CLIENT', 'TEST-E2E-MANAGER'];

    const prisma = app.get(PrismaService);
    await prisma.profile.createMany({
      data: [
        {
          id: createdProfileIds[0],
          fullName: 'Анна Демонстрационная',
          loginEmail: 'test-client@example.test',
          passwordHash: 'test-hash',
          role: 'CLIENT',
        },
        {
          id: createdProfileIds[1],
          fullName: 'Менеджер Демонстрационный',
          loginEmail: 'test-manager@example.test',
          passwordHash: 'test-hash',
          role: 'MANAGER',
        },
      ],
      skipDuplicates: true,
    });
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('requires a signed-in session and enforces manager roles', async () => {
    await request(app.getHttpServer()).get('/__test/manager').expect(401);

    const customerLogin = await request(app.getHttpServer())
      .post('/auth/fake-login')
      .send({ profileId: createdProfileIds[0] })
      .expect(201);
    const customerCookie = customerLogin.headers['set-cookie'][0].split(';')[0];
    createdSessionIds.push(customerCookie.slice(4).split('.')[0]);

    await request(app.getHttpServer())
      .get('/__test/manager')
      .set('Cookie', customerCookie)
      .expect(403);

    const managerLogin = await request(app.getHttpServer())
      .post('/auth/fake-login')
      .send({ profileId: createdProfileIds[1] })
      .expect(201);
    const managerCookie = managerLogin.headers['set-cookie'][0].split(';')[0];
    createdSessionIds.push(managerCookie.slice(4).split('.')[0]);

    await request(app.getHttpServer())
      .get('/__test/manager')
      .set('Cookie', managerCookie)
      .expect(200)
      .expect({ allowed: true });
  });

  it('creates one active conversation for concurrent first access', async () => {
    const login = await request(app.getHttpServer())
      .post('/auth/fake-login')
      .send({ profileId: createdProfileIds[0] })
      .expect(201);
    const cookie = login.headers['set-cookie'][0].split(';')[0];
    createdSessionIds.push(cookie.slice(4).split('.')[0]);

    const repository = app.get(ConversationsRepository);
    const originalFindOrCreate = repository.findOrCreateActiveForProfile.bind(repository);
    const requestCount = 12;
    let firstAccessCalls = 0;
    let releaseFirstAccess!: () => void;
    let rejectFirstAccess!: (error: Error) => void;
    const bothRequestsReady = new Promise<void>((resolve, reject) => {
      releaseFirstAccess = resolve;
      rejectFirstAccess = reject;
    });
    const timeout = setTimeout(
      () => rejectFirstAccess(new Error(`Only ${firstAccessCalls} of ${requestCount} requests reached the concurrency barrier.`)),
      10_000,
    );
    repository.findOrCreateActiveForProfile = async (profileId) => {
      firstAccessCalls += 1;
      if (firstAccessCalls === requestCount) {
        clearTimeout(timeout);
        releaseFirstAccess();
      }
      await bothRequestsReady;
      return originalFindOrCreate(profileId);
    };

    try {
      const results = await Promise.all(Array.from({ length: requestCount }, () =>
        request(app.getHttpServer())
          .get('/chat/conversation')
          .set('Cookie', cookie)
          .expect(200),
      ));

      expect(firstAccessCalls).toBe(requestCount);
      expect(new Set(results.map(({ body }) => body.id)).size).toBe(1);
      expect(results[0].body).not.toHaveProperty('profileId');
      expect(results[0].body).not.toHaveProperty('assignedManagerId');
      const prisma = app.get(PrismaService);
      const conversations = await prisma.conversation.count({
        where: { profileId: createdProfileIds[0], status: { not: 'CLOSED' } },
      });
      expect(conversations).toBe(1);
      const welcomeMessages = await prisma.message.count({
        where: { conversationId: results[0].body.id },
      });
      expect(welcomeMessages).toBe(1);
    } finally {
      clearTimeout(timeout);
      releaseFirstAccess();
      repository.findOrCreateActiveForProfile = originalFindOrCreate;
    }
  }, 15_000);

  afterEach(async () => {
    if (createdSessionIds.length > 0) {
      await app.get(PrismaService).session.deleteMany({
        where: { id: { in: createdSessionIds } },
      });
    }
    if (createdProfileIds.length > 0) {
      await app.get(PrismaService).profile.deleteMany({
        where: { id: { in: createdProfileIds } },
      });
    }
    await app.close();
  });
});
