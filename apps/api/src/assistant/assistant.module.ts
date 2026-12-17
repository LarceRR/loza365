import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { EmailChangeModule } from '../email-change/email-change.module.js';
import { CertificatesModule } from '../certificates/certificates.module.js';
import { ChangeRequestsModule } from '../change-requests/change-requests.module.js';
import { KnowledgeModule } from '../knowledge/knowledge.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PhotosModule } from '../photos/photos.module.js';
import { HandoffModule } from '../handoff/handoff.module.js';
import { AssistantOrchestrator } from './assistant-orchestrator.js';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import { LLM_PROVIDER } from './assistant.types.js';
import type { LlmProvider } from './assistant.types.js';
import { OpenRouterProvider } from './llm/openrouter.provider.js';
import { ReplicateProvider } from './llm/replicate.provider.js';
import { AssistantTools } from './tools/assistant-tools.js';
import { ToolRegistry } from './tool-registry.js';

@Module({
  imports: [
    AuditModule,
    EmailChangeModule,
    CertificatesModule,
    ChangeRequestsModule,
    KnowledgeModule,
    OrdersModule,
    PhotosModule,
    HandoffModule,
  ],
  providers: [
    AssistantOrchestrator,
    AssistantTools,
    ToolRegistry,
    OpenRouterProvider,
    ReplicateProvider,
    {
      provide: LLM_PROVIDER,
      inject: [APP_ENV, OpenRouterProvider, ReplicateProvider],
      useFactory: (
        environment: AppEnvironment,
        openRouter: OpenRouterProvider,
        replicate: ReplicateProvider,
      ): LlmProvider =>
        environment.LLM_PROVIDER === 'replicate' ? replicate : openRouter,
    },
  ],
  exports: [AssistantOrchestrator, ToolRegistry],
})
export class AssistantModule {}
