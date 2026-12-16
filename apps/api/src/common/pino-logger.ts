import { Injectable, LoggerService } from '@nestjs/common';
import pino from 'pino';

export function redactLogMessage(value: string): string {
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/\+?\d(?:[\s().-]*\d){9,14}/g, '[redacted-phone]')
    .replace(/(password|пароль|token|токен|authorization|cookie)(\s*[:=]\s*)\S+/gi, '$1$2[REDACTED]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[REDACTED-TOKEN]');
}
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
  log(message: unknown, ..._optionalParams: unknown[]): void {
    logger.info({ context: '[structured context omitted]' }, redactLogMessage(String(message)));
  }

  error(message: unknown, ..._optionalParams: unknown[]): void {
    logger.error({ context: '[structured context omitted]' }, redactLogMessage(String(message)));
  }

  warn(message: unknown, ..._optionalParams: unknown[]): void {
    logger.warn({ context: '[structured context omitted]' }, redactLogMessage(String(message)));
  }

  debug(message: unknown, ..._optionalParams: unknown[]): void {
    logger.debug({ context: '[structured context omitted]' }, redactLogMessage(String(message)));
  }

  verbose(message: unknown, ..._optionalParams: unknown[]): void {
    logger.trace({ context: '[structured context omitted]' }, redactLogMessage(String(message)));
  }

  fatal(message: unknown, ..._optionalParams: unknown[]): void {
    logger.fatal({ context: '[structured context omitted]' }, redactLogMessage(String(message)));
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
