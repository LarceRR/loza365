import { Module } from '@nestjs/common';
import { CertificatesModule } from '../certificates/certificates.module.js';
import { KnowledgeModule } from '../knowledge/knowledge.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { AssistantOrchestrator } from './assistant-orchestrator.js';
import { LLM_PROVIDER } from './assistant.types.js';
import { OpenRouterProvider } from './llm/openrouter.provider.js';
import { AssistantTools } from './tools/assistant-tools.js';
import { ToolRegistry } from './tool-registry.js';

@Module({
  imports: [CertificatesModule, KnowledgeModule, OrdersModule],
  providers: [
    AssistantOrchestrator,
    AssistantTools,
    ToolRegistry,
    OpenRouterProvider,
    { provide: LLM_PROVIDER, useExisting: OpenRouterProvider },
  ],
  exports: [AssistantOrchestrator],
})
export class AssistantModule {}
