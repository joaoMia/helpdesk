import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.url().optional(),
  DIRECT_DATABASE_URL: z.url().optional(),
  DEMO_MODE: z.enum(['true', 'false']).default('false'),
  DEMO_REQUESTER_ID: z.uuid().optional(),
  DEMO_TECHNICIAN_ID: z.uuid().optional(),
  DEMO_ADMIN_ID: z.uuid().optional(),
  DEMO_SESSION_SECONDS: z.coerce
    .number()
    .int()
    .min(300)
    .max(7200)
    .default(7200),
  DEMO_DAILY_LIMIT_SCALE: z.coerce.number().min(0.1).max(2).default(1),
  DEMO_STORAGE_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(1048576)
    .max(104857600)
    .default(52428800),
  ATTACHMENT_STORAGE: z.enum(['local', 'blob']).default('local'),
  BLOB_READ_WRITE_TOKEN: z.string().optional(),
  TEST_DATABASE_URL: z.url().optional(),
  ATTACHMENT_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(20 * 1024 * 1024)
    .default(10 * 1024 * 1024),
  ATTACHMENT_MAX_COUNT: z.coerce.number().int().min(1).max(20).default(10),
  AUTH_JWT_SECRET: z.string().optional(),
  AUTH_CSRF_SECRET: z.string().optional(),
  AUTH_ORIGINS: z.string().optional(),
  AUTH_COOKIE_SECURE: z.string().optional(),
  AUTH_ALLOW_LOCAL_HTTP: z.string().optional(),
});

export function parseEnvironment(input: Record<string, string | undefined>) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = [
      ...new Set(result.error.issues.map((issue) => issue.path.join('.'))),
    ];
    throw new Error(`Configuração de ambiente inválida: ${fields.join(', ')}.`);
  }
  if (
    result.data.DEMO_MODE === 'true' &&
    (!result.data.DEMO_REQUESTER_ID ||
      !result.data.DEMO_TECHNICIAN_ID ||
      !result.data.DEMO_ADMIN_ID ||
      new Set([
        result.data.DEMO_REQUESTER_ID,
        result.data.DEMO_TECHNICIAN_ID,
        result.data.DEMO_ADMIN_ID,
      ]).size !== 3)
  )
    throw new Error('Identidades demonstrativas ausentes ou repetidas.');
  if (
    input.VERCEL === '1' &&
    (result.data.NODE_ENV !== 'production' ||
      result.data.ATTACHMENT_STORAGE !== 'blob')
  )
    throw new Error(
      'Hospedagem exige produção e anexos em armazenamento privado persistente.',
    );
  if (
    result.data.ATTACHMENT_STORAGE === 'blob' &&
    !result.data.BLOB_READ_WRITE_TOKEN
  )
    throw new Error('Token do armazenamento privado ausente.');
  if (
    result.data.DEMO_MODE === 'true' &&
    result.data.ATTACHMENT_MAX_BYTES > 3 * 1024 * 1024
  )
    throw new Error('Demonstração exige limite máximo de 3 MB por anexo.');
  return result.data;
}

export function loadEnvironment() {
  // O mesmo caminho relativo funciona em src/config e dist/config.
  const envFile = new URL('../../../../.env', import.meta.url);
  const local = existsSync(envFile)
    ? parseEnv(readFileSync(envFile, 'utf8'))
    : {};
  return parseEnvironment({ ...local, ...process.env });
}
