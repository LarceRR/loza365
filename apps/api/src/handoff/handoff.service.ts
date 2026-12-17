import { Injectable, NotFoundException } from '@nestjs/common';
import { HandoffRepository } from './handoff.repository.js';

@Injectable()
export class HandoffService {
  constructor(private readonly handoff: HandoffRepository) {}

  private createTicket(input: {
    profileId: string;
    conversationId: string;
    summary: string;
    facts: string[];
    openQuestion: string;
    priority?: 'NORMAL' | 'URGENT';
  }) {
    return this.handoff.createOrFindClientTicket({
      ...input,
      priority: input.priority ?? 'NORMAL',
    });
  }

  async requestFromAssistant(input: {
    profileId: string;
    conversationId: string;
    summary: string;
    facts: string[];
    openQuestion: string;
    priority?: 'NORMAL' | 'URGENT';
  }) {
    try {
      const result = await this.createTicket(input);
      return {
        // "created" means the handoff is persisted and available to a manager.
        // Reusing an existing deduplicated ticket is a successful handoff too.
        created: true,
        reused: !result.created,
        ticketNumber: result.ticket.number,
        status: result.ticket.status,
        assigned: result.ticket.assignedTo !== null,
        message: result.message,
      };
    } catch {
      return { created: false, error: 'HANDOFF_UNAVAILABLE' as const };
    }
  }

  requestFromClient(input: { profileId: string; conversationId: string }) {
    return this.createTicket({
      ...input,
      summary: 'Клиент попросил связать его с менеджером',
      facts: ['Клиент запросил связь с менеджером через чат.'],
      openQuestion: 'Изучить переписку и продолжить решение исходного вопроса клиента.',
      priority: 'NORMAL',
    });
  }

  requestFromSystem(input: {
    profileId: string;
    conversationId: string;
    summary: string;
    facts: string[];
    openQuestion: string;
    priority?: 'NORMAL' | 'URGENT';
  }) {
    return this.createTicket(input);
  }

  queue() {
    return this.handoff.listQueue();
  }

  async ticket(ticketId: string) {
    const ticket = await this.handoff.findTicket(ticketId);
    if (!ticket) throw new NotFoundException();
    return ticket;
  }

  async claim(ticketId: string, managerId: string) {
    await this.handoff.claimTicket(ticketId, managerId);
    return this.ticket(ticketId);
  }

  reply(input: {
    ticketId: string;
    managerId: string;
    text: string;
    clientMessageId: string;
  }) {
    return this.handoff.addManagerMessage(input);
  }

  resolve(ticketId: string, managerId: string) {
    return this.handoff.resolveTicket(ticketId, managerId);
  }
}
