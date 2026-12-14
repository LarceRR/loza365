import { Inject, Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { APP_ENV } from '../config/env.js';
import type { AppEnvironment } from '../config/env.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ConversationsRepository } from './conversations.repository.js';

const logger = new Logger('ConversationsGateway');

type RealtimeSocket = Socket & {
  data: {
    profileId?: string;
    conversationId?: string;
  };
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
  implements
    OnGatewayInit<Namespace>,
    OnGatewayConnection<RealtimeSocket>,
    OnGatewayDisconnect<RealtimeSocket>
{
  @WebSocketServer()
  namespace!: Namespace;

  constructor(
    private readonly sessions: SessionGuard,
    private readonly conversations: ConversationsRepository,
    @Inject(APP_ENV) private readonly environment: AppEnvironment,
  ) {}

  afterInit(namespace: Namespace): void {
    // Socket.IO middleware runs before the connection is accepted, unlike
    // async handleConnection hooks which Nest does not await as a gate.
    namespace.use((client, next) => {
      void this.authenticate(client as RealtimeSocket)
        .then(() => next())
        .catch(() => next(new Error('Unauthorized')));
    });
  }

  private async authenticate(client: RealtimeSocket): Promise<void> {
    const origin = client.handshake.headers.origin;
    if (
      typeof origin !== 'string' ||
      new URL(origin).origin !== new URL(this.environment.WEB_ORIGIN).origin
    ) {
      throw new Error('Untrusted origin');
    }

    const authenticated = await this.sessions.authenticateCookieHeader(
      client.handshake.headers.cookie,
    );
    if (!authenticated || authenticated.user.role !== 'CLIENT') {
      throw new Error('Unauthorized session');
    }
    client.data.profileId = authenticated.user.profileId;
  }

  async handleConnection(client: RealtimeSocket): Promise<void> {
    try {
      const profileId = client.data.profileId;
      if (!profileId) {
        client.disconnect(true);
        return;
      }

      // Never accept a conversation ID from the browser. Resolve the room
      // from the authenticated profile on the server.
      const conversation = await this.conversations.findActiveForProfile(profileId);
      if (!conversation) {
        client.disconnect(true);
        return;
      }

      client.data.conversationId = conversation.id;
      await client.join(conversationRoom(conversation.id));
      client.emit('chat:ready', {
        conversationId: conversation.id,
        recovered: client.recovered,
      });
      logger.log(`Client connected to conversation ${conversation.id}`);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: RealtimeSocket): void {
    if (client.data.conversationId) {
      logger.log(`Client disconnected from conversation ${client.data.conversationId}`);
    }
  }

  publishMessage(conversationId: string, message: unknown): void {
    this.namespace?.to(conversationRoom(conversationId)).emit('chat:message', {
      conversationId,
      message,
    });
  }

  publishTask(conversationId: string, task: unknown): void {
    this.namespace?.to(conversationRoom(conversationId)).emit('chat:task', {
      conversationId,
      task,
    });
  }
}
