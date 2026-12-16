import { BadRequestException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { EmailChangeConfirmationController } from './email-change.controller.js';
import type { EmailChangeService } from './email-change.service.js';

describe('EmailChangeConfirmationController', () => {
  it('validates a sufficiently long token before invoking confirmation', async () => {
    const service = { confirm: vi.fn().mockResolvedValue({ changed: true }) };
    const controller = new EmailChangeConfirmationController(service as unknown as EmailChangeService);
    const token = 'a'.repeat(32);

    await expect(controller.confirm({ token })).resolves.toEqual({ changed: true });
    expect(service.confirm).toHaveBeenCalledWith(token);
    expect(() => controller.confirm({ token: 'too-short' })).toThrow(BadRequestException);
    expect(service.confirm).toHaveBeenCalledTimes(1);
  });

  it('requires an explicit POST request to consume the confirmation token', () => {
    const handler = Object.getOwnPropertyDescriptor(
      EmailChangeConfirmationController.prototype,
      'confirm',
    )?.value;
    if (!handler) throw new Error('Confirmation handler is missing');
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('confirm');
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.POST);
  });
});
