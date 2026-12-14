import { Inject, Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ConversationsRepository } from './conversations.repository.js';

const logger = new Logger('ConversationsGateway');

type RealtimeSocket = Socket & {
  data: { profileId?: string; conversationId?: string };
};

export function conversationRoom(conversationId: string): string {
  return `conversation:${conversationId}`;
}

@WebSocketGateway({
  namespace: '/chat',
  cors: {
    origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
    credentials: true,
  },
  connectionStateRecovery: {
    maxDisconnectionDuration: 120_000,
    skipMiddlewares: false,
  },
})
export class ConversationsGateway
  implements OnGatewayConnection<RealtimeSocket>, OnGatewayDisconnect<RealtimeSocket>
{
  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly sessions: SessionGuard,
    private readonly conversations: ConversationsRepository,
    @Inject(APP_ENV) private readonly environment: AppEnvironment,
  ) {}

  async handleConnection(client: RealtimeSocket): Promise<void> {
    try {
      const origin = client.handshake.headers.origin;
      if (
        typeof origin !== 'string' ||
        new URL(origin).origin !== new URL(this.environment.WEB_ORIGIN).origin
      ) {
        client.disconnect(true);
        return;
      }

      const authenticated = await this.sessions.authenticateCookieHeader(
        client.handshake.headers.cookie,
      );
      if (!authenticated || authenticated.user.role !== 'CLIENT') {
        client.disconnect(true);
        return;
      }

      const conversation = await this.conversations.findActiveForProfile(
        authenticated.user.profileId,
      );
      if (!conversation) {
        client.disconnect(true);
        return;
      }

      client.data.profileId = authenticated.user.profileId;
      client.data.conversationId = conversation.id;
      await client.join(conversationRoom(conversation.id));
      client.emit('chat:ready', {
        conversationId: conversation.id,
        recovered: client.recovered,
      });
      logger.log(`Client connected to conversation ${conversation.id}`);
    } catch {
      // Authentication and room lookup failures never expose details to the client.
      client.disconnect(true);
    }
  }

  handleDisconnect(client: RealtimeSocket): void {
    if (client.data.conversationId) {
      logger.log(`Client disconnected from conversation ${client.data.conversationId}`);
    }
  }

  publishMessage(conversationId: string, message: unknown): void {
    this.server?.to(conversationRoom(conversationId)).emit('chat:message', {
      conversationId,
      message,
    });
  }

  publishTask(conversationId: string, task: unknown): void {
    this.server?.to(conversationRoom(conversationId)).emit('chat:task', {
      conversationId,
      task,
    });
  }
}
