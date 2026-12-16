import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EmailChangeConfirmationController, EmailChangeController, DevMailboxController } from './email-change.controller.js';
import { EmailChangeService } from './email-change.service.js';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [EmailChangeConfirmationController, EmailChangeController, DevMailboxController],
  providers: [EmailChangeService],
  exports: [EmailChangeService],
})
export class EmailChangeModule {}
