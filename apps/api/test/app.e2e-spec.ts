import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { AuthModule } from './../src/auth/auth.module.js';
import { Roles } from './../src/auth/roles.decorator.js';
import { RolesGuard } from './../src/auth/roles.guard.js';
import { SessionGuard } from './../src/auth/session.guard.js';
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
