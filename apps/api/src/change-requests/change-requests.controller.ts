import {
  BadRequestException,
  Controller,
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
import { ChangeRequestsService } from './change-requests.service.js';

const actionIdSchema = z.string().uuid();

function parseActionId(value: string) {
  const parsed = actionIdSchema.safeParse(value);
  if (!parsed.success) throw new BadRequestException('Invalid action id');
  return parsed.data;
}

@Controller('actions')
@UseGuards(SessionGuard, RolesGuard)
@Roles('CLIENT')
export class ChangeRequestsController {
  constructor(private readonly changes: ChangeRequestsService) {}

  @Post(':id/confirm')
  confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rawId: string,
  ) {
    return this.changes.confirm(user, parseActionId(rawId));
  }

  @Post(':id/cancel')
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rawId: string,
  ) {
    return this.changes.cancel(user, parseActionId(rawId));
  }
}
