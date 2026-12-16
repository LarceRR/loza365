import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { validateEnvironment } from '../../config/env.js';
import { OpenRouterProvider } from './openrouter.provider.js';

describe('OpenRouterProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function createProvider(apiKey?: string) {
    return new OpenRouterProvider(
      validateEnvironment({
        NODE_ENV: 'development',
        ...(apiKey ? { OPENROUTER_API_KEY: apiKey } : {}),
      }),
    );
  }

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
  });

  it('logs the upstream HTTP status and safe error details without exposing the API key', async () => {
    const apiKey = 'sk-or-v1-test-secret-value-123456789';
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 401,
            message: 'Invalid API key',
          },
        }),
        {
          status: 401,
          headers: { 'x-request-id': 'openrouter-request-123' },
        },
      ),
    );
    const logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const provider = createProvider(apiKey);

    await expect(provider.chat({ messages: [], tools: [] })).rejects.toThrow(
      ServiceUnavailableException,
    );

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledTimes(1);
    const logged = String(logError.mock.calls[0][0]);
    expect(logged).toContain('"reason":"http_error"');
    expect(logged).toContain('"status":401');
    expect(logged).toContain('"providerErrorMessage":"Invalid API key"');
    expect(logged).toContain('openrouter-request-123');
    expect(logged).not.toContain(apiKey);
  });

  it('logs a clear diagnostic when the API key is missing', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const provider = createProvider();

    await expect(provider.chat({ messages: [], tools: [] })).rejects.toThrow(
      ServiceUnavailableException,
    );

    expect(fetch).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('"reason":"missing_api_key"'),
    );
  });

  it('logs network errors and their nested system error code', async () => {
    const cause = Object.assign(new Error('connect timeout'), {
      code: 'ECONNRESET',
    });
    const error = Object.assign(new TypeError('fetch failed'), { cause });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(error);
    const logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const provider = createProvider('test-api-key');

    await expect(provider.chat({ messages: [], tools: [] })).rejects.toThrow(
      ServiceUnavailableException,
    );

    expect(logError).toHaveBeenCalledTimes(2);
    const logged = String(logError.mock.calls[1][0]);
    expect(logged).toContain('"reason":"network_error"');
    expect(logged).toContain('"causeCode":"ECONNRESET"');
  });

  it('logs when the provider responds with an unexpected payload', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
    );
    const logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const provider = createProvider('test-api-key');

    await expect(provider.chat({ messages: [], tools: [] })).rejects.toThrow(
      ServiceUnavailableException,
    );

    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('"reason":"invalid_provider_response"'),
    );
  });
});
