import { validateEnvironment } from './env.js';

describe('validateEnvironment LLM provider configuration', () => {
  it('keeps OpenRouter as the backwards-compatible default', () => {
    const environment = validateEnvironment({ NODE_ENV: 'test' });

    expect(environment.LLM_PROVIDER).toBe('openrouter');
    expect(environment.OPENROUTER_MODEL).toBe('openai/gpt-4o-mini');
  });

  it('accepts Replicate and supplies the DeepSeek model default', () => {
    const environment = validateEnvironment({
      NODE_ENV: 'test',
      LLM_PROVIDER: 'replicate',
    });

    expect(environment.LLM_PROVIDER).toBe('replicate');
    expect(environment.REPLICATE_MODEL).toBe('deepseek-ai/deepseek-v3.1');
  });

  it('rejects Replicate model identifiers outside owner/name format', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        LLM_PROVIDER: 'replicate',
        REPLICATE_MODEL: 'deepseek-v3.1',
      }),
    ).toThrow();
  });

  it('rejects unsupported provider names', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        LLM_PROVIDER: 'some-other-provider',
      }),
    ).toThrow();
  });
});
