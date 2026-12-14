import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import type { AuthenticatedRequest } from './auth.types.js';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './current-user.decorator.js';
import { SESSION_COOKIE, SessionGuard } from './session.guard.js';

const fakeLoginSchema = z
  .object({
    profileId: z
      .string()
      .min(1)
      .max(40)
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
  })
  .strict();

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    @Inject(APP_ENV) private readonly environment: AppEnvironment,
  ) {}

  @Get('test-profiles')
  getTestProfiles() {
    return this.authService.listTestProfiles();
  }

  @Post('fake-login')
  async fakeLogin(
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const parsed = fakeLoginSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid profileId');

    const result = await this.authService.fakeLogin(parsed.data.profileId);
    const maxAge = Math.floor((result.expiresAt.getTime() - Date.now()) / 1000);
    response.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=${result.cookieValue}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${this.environment.NODE_ENV === 'production' ? '; Secure' : ''}`,
    );
    return { user: result.user };
  }

  @Post('logout')
  @UseGuards(SessionGuard)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (request.sessionId) await this.authService.logout(request.sessionId);
    response.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${this.environment.NODE_ENV === 'production' ? '; Secure' : ''}`,
    );
    return { loggedOut: true };
  }

  @Get('me')
  @UseGuards(SessionGuard)
  getCurrentUser(@CurrentUser() user: AuthenticatedRequest['user']) {
    return { user };
  }
}
