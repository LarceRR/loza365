import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { z } from 'zod';

dotenv.config({ path: resolve(process.cwd(), '.env') });
dotenv.config({ path: resolve(process.cwd(), '../../.env') });

const developmentCookieSecret =
  'loza365-development-cookie-secret-do-not-use-in-production';

const environmentSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z
    .string()
    .url()
    .default(
      'postgresql://loza365:loza365@localhost:5433/loza365?schema=public',
    ),
  COOKIE_SECRET: z.string().min(32).optional(),
  WEB_ORIGIN: z.string().url().default('http://localhost:3000'),
  LLM_PROVIDER: z.enum(['openrouter', 'replicate']).default('openrouter'),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  OPENROUTER_MODEL: z.string().min(1).default('openai/gpt-4o-mini'),
  REPLICATE_API_TOKEN: z.string().min(1).optional(),
  REPLICATE_MODEL: z
    .string()
    .regex(/^[^/\\s]+\\/[^/\\s]+(?::[^/\\s]+)?$/)
    .default('deepseek-ai/deepseek-v3.1'),
  DEMO_PASSWORD: z.string().min(8).default('loza365-demo-password'),
  FIXED_NOW: z
    .string()
    .datetime({ offset: true })
    .default('2026-12-14T12:00:00+03:00'),
});

export function validateEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
) {
  const parsed = environmentSchema.parse(environment);

  if (parsed.NODE_ENV === 'production' && !parsed.COOKIE_SECRET) {
    throw new Error('COOKIE_SECRET must be set in production');
  }

  return {
    ...parsed,
    COOKIE_SECRET: parsed.COOKIE_SECRET ?? developmentCookieSecret,
  };
}

export type AppEnvironment = ReturnType<typeof validateEnvironment>;
export const APP_ENV = Symbol('APP_ENV');
