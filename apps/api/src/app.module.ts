import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { ConfigModule } from './config/config.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { PinoLogger } from './common/pino-logger.js';

@Module({
  imports: [ConfigModule, PrismaModule, AuthModule],
  controllers: [AppController],
  providers: [AppService, PinoLogger],
  exports: [PinoLogger],
})
export class AppModule {}
