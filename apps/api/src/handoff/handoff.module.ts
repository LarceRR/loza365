import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { HandoffController } from './handoff.controller.js';
import { HandoffRepository } from './handoff.repository.js';
import { HandoffService } from './handoff.service.js';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [HandoffController],
  providers: [HandoffRepository, HandoffService],
  exports: [HandoffService],
})
export class HandoffModule {}
