import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { createHttpRequestLoggingMiddleware } from './http-request-logging.middleware.js';

describe('HTTP request logging middleware', () => {
  it('logs final route metadata after response completion without request content', () => {
    const logger = { httpRequest: vi.fn() };
    let finish: (() => void) | undefined;
    const request = {
      method: 'POST',
      path: '/chat/messages',
      baseUrl: '/chat',
      route: { path: '/messages' },
      body: { text: 'private user message' },
    };
    const response = {
      statusCode: 202,
      setHeader: vi.fn(),
      once: vi.fn((event: string, callback: () => void) => {
        if (event === 'finish') finish = callback;
        return response;
      }),
    };
    const next = vi.fn();
    const middleware = createHttpRequestLoggingMiddleware(logger as never);

    middleware(
      request as unknown as Request,
      response as unknown as Response,
      next as NextFunction,
    );

    expect(next).toHaveBeenCalledOnce();
    expect(response.setHeader).toHaveBeenCalledWith('x-request-id', expect.any(String));
    expect(logger.httpRequest).not.toHaveBeenCalled();

    response.statusCode = 202;
    finish?.();

    expect(logger.httpRequest).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      route: '/chat/messages',
      statusCode: 202,
      requestId: expect.any(String),
      durationMs: expect.any(Number),
    }));
    expect(JSON.stringify(logger.httpRequest.mock.calls)).not.toContain('private user message');
  });
});
