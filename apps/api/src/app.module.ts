import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { ConfigModule } from './config/config.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { PinoLogger } from './common/pino-logger.js';
import { CertificatesModule } from './certificates/certificates.module.js';
import { KnowledgeModule } from './knowledge/knowledge.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { PolicyModule } from './policy/policy.module.js';
import { ProfilesModule } from './profiles/profiles.module.js';
import { ConversationsModule } from './conversations/conversations.module.js';
import { HandoffModule } from './handoff/handoff.module.js';
import { EmailChangeModule } from './email-change/email-change.module.js';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    AuthModule,
    ProfilesModule,
    OrdersModule,
    CertificatesModule,
    PolicyModule,
    KnowledgeModule,
    ConversationsModule,
    HandoffModule,
    EmailChangeModule,
  ],
  controllers: [AppController],
  providers: [AppService, PinoLogger],
  exports: [PinoLogger],
})
export class AppModule {}
