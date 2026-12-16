import {
  BadRequestException, Body, Controller, Get, Header, Param, Post, UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { EmailChangeService } from './email-change.service.js';

const requestIdSchema = z.string().uuid();
const passwordSchema = z.object({ password: z.string().min(1).max(200) }).strict();
const emailSchema = z.object({ email: z.string().trim().min(3).max(255) }).strict();
const confirmationSchema = z.object({ token: z.string().min(32).max(200) }).strict();

@Controller('account/email-change')
@UseGuards(SessionGuard, RolesGuard)
@Roles('CLIENT')
export class EmailChangeController {
  constructor(private readonly service: EmailChangeService) {}

  @Get('requests/:reqId')
  get(@CurrentUser() user: AuthenticatedUser, @Param('reqId') reqId: string) {
    return this.service.get(user.profileId, parseRequestId(reqId));
  }

  @Post('requests/:reqId/verify')
  verifyPassword(@CurrentUser() user: AuthenticatedUser, @Param('reqId') reqId: string, @Body() body: unknown) {
    const parsed = passwordSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid password');
    return this.service.verifyPassword(user.profileId, parseRequestId(reqId), parsed.data.password);
  }

  @Post('requests/:reqId/new-email')
  submitEmail(@CurrentUser() user: AuthenticatedUser, @Param('reqId') reqId: string, @Body() body: unknown) {
    const parsed = emailSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid email');
    return this.service.submitNewEmail(user.profileId, parseRequestId(reqId), parsed.data.email);
  }
}

@Controller('account/email-change')
export class EmailChangeConfirmationController {
  constructor(private readonly service: EmailChangeService) {}

  @Post('confirm')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  confirm(@Body() body: unknown) {
    const parsed = confirmationSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid confirmation token');
    return this.service.confirm(parsed.data.token);
  }
}

@Controller('dev')
export class DevMailboxController {
  constructor(private readonly service: EmailChangeService) {}

  @Get('mailbox')
  mailbox() { return this.service.mailbox(); }

  @Post('reset')
  reset() { return this.service.resetMailbox(); }
}

function parseRequestId(value: string): string {
  const parsed = requestIdSchema.safeParse(value);
  if (!parsed.success) throw new BadRequestException('Invalid request id');
  return parsed.data;
}
