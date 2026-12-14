import { Module } from '@nestjs/common';
import { AssistantModule } from '../assistant/assistant.module.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsRepository } from './conversations.repository.js';
import { ConversationsService } from './conversations.service.js';
import { ChatRateLimiter } from './chat-rate-limiter.js';

@Module({
  imports: [AssistantModule],
  controllers: [ConversationsController],
  providers: [ConversationsRepository, ConversationsService, ChatRateLimiter],
  exports: [ConversationsService],
})
export class ConversationsModule {}
