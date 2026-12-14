import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { HttpRequestLoggingInterceptor } from './http-request-logging.interceptor.js';

describe('HttpRequestLoggingInterceptor', () => {
  it('logs route metadata and timing, not request content', async () => {
    const logger = { httpRequest: vi.fn() };
    const request = {
      method: 'POST',
      path: '/chat/messages',
      baseUrl: '/chat',
      route: { path: '/messages' },
    };
    const response = { statusCode: 202, setHeader: vi.fn() };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    };
    const interceptor = new HttpRequestLoggingInterceptor(logger as never);

    await new Promise<void>((resolve, reject) => {
      interceptor.intercept(context as never, { handle: () => of({ accepted: true }) }).subscribe({
        complete: resolve,
        error: reject,
      });
    });

    expect(response.setHeader).toHaveBeenCalledWith('x-request-id', expect.any(String));
    expect(logger.httpRequest).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      route: '/chat/messages',
      statusCode: 202,
      requestId: expect.any(String),
      durationMs: expect.any(Number),
    }));
    expect(JSON.stringify(logger.httpRequest.mock.calls)).not.toContain('accepted');
  });
});
