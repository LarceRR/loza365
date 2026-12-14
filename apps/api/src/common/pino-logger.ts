import { Injectable, LoggerService } from '@nestjs/common';
import pino from 'pino';

const logger = pino({
  redact: [
    'password',
    'passwordHash',
    'token',
    'authorization',
    'cookie',
    'apiKey',
    'email',
    'phone',
    'fullName',
    'recipientName',
    'oldValue',
    'newValue',
    '*.password',
    '*.passwordHash',
    '*.token',
    '*.authorization',
    '*.apiKey',
    '*.email',
    '*.loginEmail',
    '*.deliveryEmail',
    '*.recipientEmail',
    '*.phone',
    '*.fullName',
    '*.recipientName',
    '*.oldValue',
    '*.newValue',
    'req.body.password',
    'req.body.email',
    'req.body.newEmail',
    'req.body.newFullName',
    'req.body.newName',
    'req.headers.cookie',
    'req.headers.authorization',
  ],
});

@Injectable()
export class PinoLogger implements LoggerService {
  log(message: unknown, ...optionalParams: unknown[]): void {
    logger.info({ context: optionalParams[0] }, String(message));
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    logger.error({ context: optionalParams[0] }, String(message));
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    logger.warn({ context: optionalParams[0] }, String(message));
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    logger.debug({ context: optionalParams[0] }, String(message));
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    logger.trace({ context: optionalParams[0] }, String(message));
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    logger.fatal({ context: optionalParams[0] }, String(message));
  }

  httpRequest(fields: {
    requestId: string;
    method: string;
    route: string;
    statusCode: number;
    durationMs: number;
  }): void {
    const message = `${fields.method} ${fields.route} ${fields.statusCode}`;
    if (fields.statusCode >= 500) logger.error(fields, message);
    else if (fields.statusCode >= 400) logger.warn(fields, message);
    else logger.info(fields, message);
  }
}
