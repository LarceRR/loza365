import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { PinoLogger } from './pino-logger.js';

export function createHttpRequestLoggingMiddleware(logger: PinoLogger) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const requestId = randomUUID();
    const startedAt = process.hrtime.bigint();

    response.setHeader('x-request-id', requestId);
    response.once('finish', () => {
      // Express assigns req.route after route matching, so log the route
      // template where possible and never include query values or body content.
      const routePath = request.route?.path;
      const route = routePath
        ? `${request.baseUrl ?? ''}${routePath}`
        : request.path.split('?')[0];
      const durationMs = Number(
        (Number(process.hrtime.bigint() - startedAt) / 1_000_000).toFixed(2),
      );

      logger.httpRequest({
        requestId,
        method: request.method,
        route,
        statusCode: response.statusCode,
        durationMs,
      });
    });

    next();
  };
}
