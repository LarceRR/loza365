import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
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

const questionnaireAnswerSchema = z.object({
  questionnaireId: z.string().trim().min(1).max(100),
  question: z.string().trim().min(2).max(300),
  selections: z.array(z.object({
    id: z.string().trim().min(1).max(40),
    label: z.string().trim().min(1).max(100),
  }).strict()).min(1).max(8),
}).strict();

const sendMessageSchema = z
  .object({
    text: z.string().trim().min(1).max(2_000),
    clientMessageId: z.string().uuid(),
    questionnaireAnswer: questionnaireAnswerSchema.optional(),
  })
  .strict();

const taskIdSchema = z.string().uuid();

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

  @Get('tasks')
  getTaskStatuses(
    @CurrentUser() user: AuthenticatedUser,
    @Query('ids') rawIds?: string,
  ) {
    const ids = rawIds?.split(',') ?? [];
    const parsed = z.array(taskIdSchema).min(1).max(100).safeParse(ids);
    if (!parsed.success) throw new BadRequestException('Invalid task IDs');
    return this.conversations.taskStatuses(user, parsed.data);
  }

  @Get('tasks/:id')
  getTaskStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rawId: string,
  ) {
    const parsed = taskIdSchema.safeParse(rawId);
    if (!parsed.success) throw new BadRequestException('Invalid task id');
    return this.conversations.taskStatus(user, parsed.data);
  }

  @Post('handoff')
  @HttpCode(HttpStatus.ACCEPTED)
  requestManager(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.sessionId) throw new BadRequestException('Invalid session');
    this.rateLimiter.consume(request.sessionId);
    return this.conversations.requestManager(user);
  }

  @Post('messages')
  @HttpCode(HttpStatus.ACCEPTED)
  sendMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
  ) {
    const parsed = sendMessageSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid message');
    if (!request.sessionId) throw new BadRequestException('Invalid session');
    this.rateLimiter.consume(request.sessionId);
    return this.conversations.send(
      user,
      parsed.data.text,
      parsed.data.clientMessageId,
      request.requestId,
      parsed.data.questionnaireAnswer,
    );
  }
}
