import { describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io';
import { validateEnvironment } from '../config/env.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ConversationsRepository } from './conversations.repository.js';
import { ConversationsGateway, conversationRoom } from './conversations.gateway.js';

describe('ConversationsGateway', () => {
  const environment = validateEnvironment({ NODE_ENV: 'test' });
  function makeSocket(origin = 'http://localhost:3000', cookie = 'sid=valid') {
    return {
      handshake: { headers: { origin, cookie } },
      data: {}, join: vi.fn(), emit: vi.fn(), disconnect: vi.fn(), recovered: false,
    } as unknown as Socket & { data: { profileId?: string; conversationId?: string } };
  }

  it('authenticates and joins only the customer active conversation', async () => {
    const sessions = { authenticateCookieHeader: vi.fn().mockResolvedValue({
      sessionId: 'session-1',
      user: { profileId: 'profile-1', role: 'CLIENT', fullName: 'Клиент' },
    }) };
    const conversations = { findActiveForProfile: vi.fn().mockResolvedValue({ id: 'conversation-1' }) };
    const gateway = new ConversationsGateway(
      sessions as unknown as SessionGuard,
      conversations as unknown as ConversationsRepository,
      environment,
    );
    const socket = makeSocket();
    await gateway.handleConnection(socket);
    expect(sessions.authenticateCookieHeader).toHaveBeenCalledWith('sid=valid');
    expect(conversations.findActiveForProfile).toHaveBeenCalledWith('profile-1');
    expect(socket.join).toHaveBeenCalledWith(conversationRoom('conversation-1'));
    expect(socket.emit).toHaveBeenCalledWith('chat:ready', {
      conversationId: 'conversation-1', recovered: false,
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
    await gateway.handleConnection(socket);
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(sessions.authenticateCookieHeader).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated sockets', async () => {
    const sessions = { authenticateCookieHeader: vi.fn().mockResolvedValue(null) };
    const conversations = { findActiveForProfile: vi.fn() };
    const gateway = new ConversationsGateway(
      sessions as unknown as SessionGuard,
      conversations as unknown as ConversationsRepository,
      environment,
    );
    const socket = makeSocket();
    await gateway.handleConnection(socket);
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(conversations.findActiveForProfile).not.toHaveBeenCalled();
  });
});
