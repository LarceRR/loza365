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
  data: { profileId?: string; conversationId?: string };
};
type SocketMiddleware = (client: Socket, next: (error?: Error) => void) => void;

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
    // Authenticate and join the private room before Socket.IO accepts the connection.
    namespace.use((client, next) => {
      void this.prepareConnection(client as RealtimeSocket)
        .then(() => next())
        .catch(() => next(new Error('Unauthorized')));
    });
  }

  private async prepareConnection(client: RealtimeSocket): Promise<void> {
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

    const conversation = await this.conversations.findActiveConversationIdForProfile(
      authenticated.user.profileId,
    );
    if (!conversation) throw new Error('Active conversation not found');

    client.data.profileId = authenticated.user.profileId;
    client.data.conversationId = conversation.id;
    await client.join(conversationRoom(conversation.id));
  }

  handleConnection(client: RealtimeSocket): void {
    if (!client.data.profileId || !client.data.conversationId) {
      client.disconnect(true);
      return;
    }
    client.emit('chat:ready', {
      conversationId: client.data.conversationId,
      recovered: client.recovered,
    });
    logger.log(`Client connected to conversation ${client.data.conversationId}`);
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
