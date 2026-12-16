import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { PinoLogger } from './pino-logger.js';
import { requestContext } from './request-context.js';

export function createHttpRequestLoggingMiddleware(logger: PinoLogger) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const requestId = randomUUID();
    const startedAt = process.hrtime.bigint();
    (request as Request & { requestId?: string }).requestId = requestId;
    response.setHeader('x-request-id', requestId);
    response.once('finish', () => {
      const routePath = request.route?.path;
      const route = routePath ? `${request.baseUrl ?? ''}${routePath}` : request.path.split('?')[0];
      const durationMs = Number((Number(process.hrtime.bigint() - startedAt) / 1_000_000).toFixed(2));
      logger.httpRequest({ requestId, method: request.method, route, statusCode: response.statusCode, durationMs });
    });
    requestContext.run(requestId, next);
  };
}
