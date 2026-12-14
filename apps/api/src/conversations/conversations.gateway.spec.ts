import { describe, expect, it, vi } from 'vitest';
import type { Namespace, Socket } from 'socket.io';
import { validateEnvironment } from '../config/env.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ConversationsRepository } from './conversations.repository.js';
import { ConversationsGateway, conversationRoom } from './conversations.gateway.js';

describe('ConversationsGateway', () => {
  const environment = validateEnvironment({ NODE_ENV: 'test' });

  function makeSocket(origin = 'http://localhost:3000', cookie = 'sid=valid') {
    return {
      handshake: { headers: { origin, cookie } },
      data: {},
      join: vi.fn(),
      emit: vi.fn(),
      disconnect: vi.fn(),
      recovered: false,
    } as unknown as Socket & { data: { profileId?: string; conversationId?: string } };
  }

  async function authenticate(gateway: ConversationsGateway, socket: Socket) {
    let middleware: ((client: Socket, next: (error?: Error) => void) => void) | undefined;
    gateway.afterInit({
      use: (handler: typeof middleware) => { middleware = handler; },
    } as unknown as Namespace);
    if (!middleware) throw new Error('Socket middleware was not registered');
    return new Promise<Error | undefined>((resolve) => {
      middleware!(socket, (error) => resolve(error));
    });
  }

  it('authenticates before accepting the socket and joins only the owner conversation', async () => {
    const sessions = {
      authenticateCookieHeader: vi.fn().mockResolvedValue({
        sessionId: 'session-1',
        user: { profileId: 'profile-1', role: 'CLIENT', fullName: 'Клиент' },
      }),
    };
    const conversations = {
      findActiveForProfile: vi.fn().mockResolvedValue({ id: 'conversation-1' }),
    };
    const gateway = new ConversationsGateway(
      sessions as unknown as SessionGuard,
      conversations as unknown as ConversationsRepository,
      environment,
    );
    const socket = makeSocket();

    expect(await authenticate(gateway, socket)).toBeUndefined();
    await gateway.handleConnection(socket);

    expect(sessions.authenticateCookieHeader).toHaveBeenCalledWith('sid=valid');
    expect(conversations.findActiveForProfile).toHaveBeenCalledWith('profile-1');
    expect(socket.join).toHaveBeenCalledWith(conversationRoom('conversation-1'));
    expect(socket.emit).toHaveBeenCalledWith('chat:ready', {
      conversationId: 'conversation-1',
      recovered: false,
    });
  });

  it('rejects untrusted origins before reading session data', async () => {
    const sessions = { authenticateCookieHeader: vi.fn() };
    const conversations = { findActiveForProfile: vi.fn() };
    const gateway = new ConversationsGateway(
      sessions as unknown as SessionGuard,
      conversations as unknown as ConversationsRepository,
      environment,
    );
    const socket = makeSocket('https://attacker.example');

    expect(await authenticate(gateway, socket)).toBeInstanceOf(Error);
    expect(sessions.authenticateCookieHeader).not.toHaveBeenCalled();
    expect(conversations.findActiveForProfile).not.toHaveBeenCalled();
  });

  it('rejects an unauthenticated socket before joining a room', async () => {
    const sessions = { authenticateCookieHeader: vi.fn().mockResolvedValue(null) };
    const conversations = { findActiveForProfile: vi.fn() };
    const gateway = new ConversationsGateway(
      sessions as unknown as SessionGuard,
      conversations as unknown as ConversationsRepository,
      environment,
    );
    const socket = makeSocket();

    expect(await authenticate(gateway, socket)).toBeInstanceOf(Error);
    expect(conversations.findActiveForProfile).not.toHaveBeenCalled();
  });
});
