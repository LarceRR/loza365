import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AssistantOrchestrator } from '../assistant/assistant-orchestrator.js';
import { ConversationsRepository } from './conversations.repository.js';

type ActiveConversation = NonNullable<
  Awaited<ReturnType<ConversationsRepository['findActiveForProfile']>>
>;

@Injectable()
export class ConversationsService {
  constructor(
    private readonly conversations: ConversationsRepository,
    private readonly assistant: AssistantOrchestrator,
  ) {}

  async getCurrent(profile: AuthenticatedUser) {
    let conversation = await this.conversations.findActiveForProfile(
      profile.profileId,
    );
    if (!conversation)
      conversation = await this.conversations.create(profile.profileId);
    return {
      id: conversation.id,
      status: conversation.status,
      messages: conversation.messages,
    };
  }

  async messages(profile: AuthenticatedUser, afterId?: string) {
    const conversation = await this.getCurrent(profile);
    const cursor = afterId
      ? await this.conversations.findMessage(conversation.id, afterId)
      : undefined;
    if (afterId && !cursor) throw new NotFoundException();
    return this.conversations.findMessagesAfter(
      conversation.id,
      cursor ?? undefined,
    );
  }

  async send(profile: AuthenticatedUser, text: string) {
    const conversation = await this.conversations.findActiveForProfile(
      profile.profileId,
    );
    if (!conversation) {
      const created = await this.conversations.create(profile.profileId);
      return this.sendToConversation(profile, text, created);
    }
    return this.sendToConversation(profile, text, conversation);
  }

  private async sendToConversation(
    profile: AuthenticatedUser,
    text: string,
    conversation: ActiveConversation,
  ) {
    if (conversation.status === 'CLOSED') throw new ConflictException();

    const userMessage = await this.conversations.createMessage({
      conversationId: conversation.id,
      senderId: profile.profileId,
      role: 'USER',
      text,
    });

    if (conversation.status !== 'AI_ACTIVE') {
      return { conversationId: conversation.id, messages: [userMessage] };
    }

    const response = await this.assistant.respond(
      { profileId: profile.profileId, conversationId: conversation.id },
      [...conversation.messages, userMessage]
        .filter((message) => message.role !== 'SYSTEM')
        .map((message) => ({
          role: message.role as 'USER' | 'ASSISTANT' | 'MANAGER',
          text: message.text,
        })),
    );
    const answer = await this.conversations.createMessage({
      conversationId: conversation.id,
      role: 'ASSISTANT',
      text: response.text,
      meta: {
        sources: response.sources,
        ...(response.confirmationCard
          ? { confirmationCard: response.confirmationCard }
          : {}),
      },
    });
    return { conversationId: conversation.id, messages: [userMessage, answer] };
  }
}
