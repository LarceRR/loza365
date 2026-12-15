import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { HandoffService } from './handoff.service.js';

const managerMessageSchema = z.object({
  text: z.string().trim().min(1).max(2_000),
  clientMessageId: z.string().uuid(),
}).strict();

@Controller('manager/tickets')
@UseGuards(SessionGuard, RolesGuard)
@Roles('MANAGER')
export class HandoffController {
  constructor(private readonly handoff: HandoffService) {}

  @Get()
  getQueue() {
    return this.handoff.queue();
  }

  @Get(':id')
  getTicket(@Param('id') id: string) {
    return this.handoff.ticket(id);
  }

  @Post(':id/take')
  claim(
    @CurrentUser() manager: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.handoff.claim(id, manager.profileId);
  }

  @Post(':id/messages')
  sendMessage(
    @CurrentUser() manager: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = managerMessageSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid message');
    return this.handoff.reply({
      ticketId: id,
      managerId: manager.profileId,
      text: parsed.data.text,
      clientMessageId: parsed.data.clientMessageId,
    });
  }

  @Post(':id/resolve')
  resolve(
    @CurrentUser() manager: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.handoff.resolve(id, manager.profileId);
  }
}
