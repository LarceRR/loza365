import { HttpException, Injectable, HttpStatus } from '@nestjs/common';

const WINDOW_MS = 60_000;
const MAX_MESSAGES_PER_WINDOW = 20;

@Injectable()
export class ChatRateLimiter {
  private readonly windows = new Map<
    string,
    { startedAt: number; count: number }
  >();

  consume(sessionId: string, now = Date.now()): void {
    for (const [key, window] of this.windows) {
      if (now - window.startedAt >= WINDOW_MS) this.windows.delete(key);
    }

    const window = this.windows.get(sessionId);
    if (!window || now - window.startedAt >= WINDOW_MS) {
      this.windows.set(sessionId, { startedAt: now, count: 1 });
      return;
    }
    if (window.count >= MAX_MESSAGES_PER_WINDOW) {
      throw new HttpException(
        'Chat message rate limit exceeded',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    window.count += 1;
  }
}
