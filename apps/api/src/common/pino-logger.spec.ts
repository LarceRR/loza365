import { describe, expect, it } from 'vitest';
import { redactLogMessage } from './pino-logger.js';

describe('PII log redaction', () => {
  it('redacts email addresses, phone numbers, passwords and long tokens', () => {
    const result = redactLogMessage('contact jane.doe@example.test phone +1 (555) 123-4567 password=hunter2 token=abcdefghijklmnopqrstuvwxyz0123456789');
    expect(result).not.toContain('jane.doe@example.test');
    expect(result).not.toContain('+1 (555) 123-4567');
    expect(result).not.toContain('hunter2');
    expect(result).not.toContain('abcdefghijklmnopqrstuvwxyz0123456789');
    expect(result).toContain('[redacted-email]');
    expect(result).toContain('[redacted-phone]');
    expect(result).toContain('[REDACTED]');
  });
});
