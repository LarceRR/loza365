import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { CertificatesModule } from '../certificates/certificates.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { PolicyModule } from '../policy/policy.module.js';
import { ProfilesModule } from '../profiles/profiles.module.js';
import { ChangeRequestsController } from './change-requests.controller.js';
import { ChangeRequestsRepository } from './change-requests.repository.js';
import { ChangeRequestsService } from './change-requests.service.js';
import { ChangeProposalService } from './change-proposal.service.js';

@Module({
  imports: [
    AuthModule,
    AuditModule,
    CertificatesModule,
    JobsModule,
    PolicyModule,
    ProfilesModule,
  ],
  controllers: [ChangeRequestsController],
  providers: [ChangeRequestsRepository, ChangeProposalService, ChangeRequestsService],
  exports: [ChangeRequestsService],
})
export class ChangeRequestsModule {}
