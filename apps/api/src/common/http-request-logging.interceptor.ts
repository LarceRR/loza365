import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { finalize } from 'rxjs';
import type { Observable } from 'rxjs';
import { PinoLogger } from './pino-logger.js';

@Injectable()
export class HttpRequestLoggingInterceptor implements NestInterceptor {
  constructor(private readonly logger: PinoLogger) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const requestId = randomUUID();
    const startedAt = process.hrtime.bigint();

    response.setHeader('x-request-id', requestId);

    return next.handle().pipe(
      finalize(() => {
        const routePath = request.route?.path;
        const route = routePath
          ? `${request.baseUrl ?? ''}${routePath}`
          : request.path.split('?')[0];
        const durationMs = Number(
          (Number(process.hrtime.bigint() - startedAt) / 1_000_000).toFixed(2),
        );

        this.logger.httpRequest({
          requestId,
          method: request.method,
          route,
          statusCode: response.statusCode,
          durationMs,
        });
      }),
    );
  }
}
