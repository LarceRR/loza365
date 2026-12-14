import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { ConversationsRepository } from './conversations.repository.js';

type ActiveConversation = NonNullable<
  Awaited<ReturnType<ConversationsRepository['findActiveForProfile']>>
>;

@Injectable()
export class ConversationsService {
  constructor(private readonly conversations: ConversationsRepository) {}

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

  async taskStatus(profile: AuthenticatedUser, taskId: string) {
    const task = await this.conversations.getAssistantTask(profile.profileId, taskId);
    if (!task) throw new NotFoundException();
    return task;
  }

  async taskStatuses(profile: AuthenticatedUser, taskIds: string[]) {
    return this.conversations.getAssistantTasks(profile.profileId, taskIds);
  }

  async send(
    profile: AuthenticatedUser,
    text: string,
    clientMessageId: string,
  ) {
    const conversation = await this.conversations.findActiveForProfile(
      profile.profileId,
    );
    let activeConversation: ActiveConversation;
    if (!conversation) {
      activeConversation = await this.conversations.create(profile.profileId);
    } else {
      activeConversation = conversation;
    }

    if (activeConversation.status === 'CLOSED') throw new ConflictException();

    const accepted = await this.conversations.enqueueUserMessage({
      conversationId: activeConversation.id,
      senderId: profile.profileId,
      text,
      clientMessageId,
      enqueueAssistant: activeConversation.status === 'AI_ACTIVE',
    });

    return {
      conversationId: activeConversation.id,
      messages: [accepted.message],
      task: accepted.task,
      duplicate: accepted.duplicate,
      accepted: true,
    };
  }
}
