import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../auth/auth.types.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ChatRateLimiter } from './chat-rate-limiter.js';
import { ConversationsService } from './conversations.service.js';

const sendMessageSchema = z
  .object({ text: z.string().trim().min(1).max(2_000) })
  .strict();

@Controller('chat')
@UseGuards(SessionGuard, RolesGuard)
@Roles('CLIENT')
export class ConversationsController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly rateLimiter: ChatRateLimiter,
  ) {}

  @Get('conversation')
  getConversation(@CurrentUser() user: AuthenticatedUser) {
    return this.conversations.getCurrent(user);
  }

  @Get('messages')
  getMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Query('after') afterId?: string,
  ) {
    if (afterId && (afterId.length > 40 || !/^[A-Za-z0-9_-]+$/.test(afterId))) {
      throw new BadRequestException('Invalid message cursor');
    }
    return this.conversations.messages(user, afterId);
  }

  @Post('messages')
  sendMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
  ) {
    const parsed = sendMessageSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid message');
    if (!request.sessionId) throw new BadRequestException('Invalid session');
    this.rateLimiter.consume(request.sessionId);
    return this.conversations.send(user, parsed.data.text);
  }
}
