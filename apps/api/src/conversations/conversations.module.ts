import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { HandoffModule } from '../handoff/handoff.module.js';
import { AssistantModule } from '../assistant/assistant.module.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsRepository } from './conversations.repository.js';
import { AssistantTaskRepository } from './assistant-task.repository.js';
import { ConversationsService } from './conversations.service.js';
import { AssistantTaskProcessor } from './assistant-task.processor.js';
import { ChatRateLimiter } from './chat-rate-limiter.js';
import { ConversationsGateway } from './conversations.gateway.js';

@Module({
  imports: [AssistantModule, AuthModule, HandoffModule],
  controllers: [ConversationsController],
  providers: [ConversationsRepository, AssistantTaskRepository, ConversationsService, ConversationsGateway, ChatRateLimiter, AssistantTaskProcessor],
  exports: [ConversationsService],
})
export class ConversationsModule {}
