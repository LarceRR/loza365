import { ServiceUnavailableException } from '@nestjs/common';
import { validateEnvironment } from '../../config/env.js';
import { OpenRouterProvider } from './openrouter.provider.js';

describe('OpenRouterProvider', () => {
  it('refuses to send any request to the external provider in production', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const provider = new OpenRouterProvider(
      validateEnvironment({
        NODE_ENV: 'production',
        COOKIE_SECRET: 'test-secret-with-more-than-32-characters',
        OPENROUTER_API_KEY: 'test-key',
      }),
    );

    await expect(provider.chat({ messages: [], tools: [] })).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });
});
