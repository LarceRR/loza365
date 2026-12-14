import { HttpException } from '@nestjs/common';
import { ChatRateLimiter } from './chat-rate-limiter.js';

describe('ChatRateLimiter', () => {
  it('limits each session to twenty valid messages per minute', () => {
    const limiter = new ChatRateLimiter();
    const now = 1_000;

    for (let count = 0; count < 20; count += 1) {
      expect(() => limiter.consume('session-1', now)).not.toThrow();
    }
    expect(() => limiter.consume('session-1', now)).toThrow(HttpException);
    expect(() => limiter.consume('session-2', now)).not.toThrow();
    expect(() => limiter.consume('session-1', now + 60_000)).not.toThrow();
  });
});
