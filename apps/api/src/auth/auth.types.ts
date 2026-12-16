import type { Request } from 'express';

export type UserRole = 'CLIENT' | 'MANAGER';

export interface AuthenticatedUser {
  profileId: string;
  role: UserRole;
  fullName: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  sessionId?: string;
  requestId?: string;
}
