import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { ConversationsRepository } from './conversations.repository.js';
import { ConversationsGateway } from './conversations.gateway.js';
import { HandoffService } from '../handoff/handoff.service.js';

type ActiveConversation = NonNullable<
  Awaited<ReturnType<ConversationsRepository['findActiveForProfile']>>
>;

@Injectable()
export class ConversationsService {
  constructor(
    private readonly conversations: ConversationsRepository,
    private readonly realtime: ConversationsGateway,
    private readonly handoff: HandoffService,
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

  async taskStatus(profile: AuthenticatedUser, taskId: string) {
    const task = await this.conversations.getAssistantTask(profile.profileId, taskId);
    if (!task) throw new NotFoundException();
    return task;
  }

  async taskStatuses(profile: AuthenticatedUser, taskIds: string[]) {
    return this.conversations.getAssistantTasks(profile.profileId, taskIds);
  }

  async requestManager(profile: AuthenticatedUser) {
    let conversation = await this.conversations.findActiveForProfile(profile.profileId);
    if (!conversation) conversation = await this.conversations.create(profile.profileId);
    if (conversation.status === 'CLOSED') throw new ConflictException();
    if (conversation.status !== 'AI_ACTIVE') {
      return { conversationId: conversation.id, status: conversation.status, created: false };
    }

    const result = await this.handoff.requestFromClient({
      profileId: profile.profileId,
      conversationId: conversation.id,
    });
    if (result.message) this.realtime.publishMessage(conversation.id, result.message);
    return {
      conversationId: conversation.id,
      status: result.ticket.status === 'IN_PROGRESS' ? 'MANAGER_ACTIVE' : 'WAITING_FOR_MANAGER',
      created: result.created,
      ticketNumber: result.ticket.number,
    };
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

    if (!accepted.duplicate) {
      this.realtime.publishMessage(activeConversation.id, accepted.message);
      if (accepted.task) this.realtime.publishTask(activeConversation.id, accepted.task);
    }

    return {
      conversationId: activeConversation.id,
      messages: [accepted.message],
      task: accepted.task,
      duplicate: accepted.duplicate,
      accepted: true,
    };
  }
}
