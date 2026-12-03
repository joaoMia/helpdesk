import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { afterAll, expect, it } from '@jest/globals';
import request from 'supertest';

const updates: Record<string, string> = {
  NODE_ENV: 'production',
  VERCEL: '1',
  DATABASE_URL: 'postgresql://127.0.0.1:5432/helpdesk_demo',
  ATTACHMENT_STORAGE: 'blob',
  BLOB_READ_WRITE_TOKEN: 'test-only-token',
  ATTACHMENT_MAX_BYTES: '3145728',
  AUTH_JWT_SECRET: randomBytes(32).toString('base64url'),
  AUTH_CSRF_SECRET: randomBytes(32).toString('base64url'),
  AUTH_ORIGINS: 'https://helpdesk.example.invalid',
  AUTH_COOKIE_SECURE: 'true',
  AUTH_ALLOW_LOCAL_HTTP: 'false',
  DEMO_MODE: 'false',
};
const previous = Object.fromEntries(
  Object.keys(updates).map((key) => [key, process.env[key]]),
);
Object.assign(process.env, updates);
afterAll(() => {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

it('exporta Express sem abrir listener e preserva a rota da API', async () => {
  const { default: handler } = await import('../src/vercel-handler.js');
  const response = await request(handler).get('/api/index?route=health');
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ status: 'ok', service: 'helpdesk-api' });
  await request(handler).get('/api/index?route=../auth').expect(404);
}, 30000);

it('remove a query pré-processada da Vercel antes de entregar a requisição ao Express', async () => {
  const deployment = JSON.parse(
    readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8'),
  ) as { rewrites: { source: string; destination: string }[] };
  expect(deployment.rewrites).toContainEqual({
    source: '/api/:route*',
    destination: '/api/index?route=:route*',
  });
  const { default: handler } = await import('../src/vercel-handler.js');
  const response = await request(
    (req: IncomingMessage, res: ServerResponse) => {
      (req as typeof req & { query?: unknown }).query = {
        route: 'health',
        page: '2',
      };
      handler(req, res);
      expect(Object.hasOwn(req, 'query')).toBe(false);
      expect(req.url).toBe('/health?page=2');
    },
  ).get('/api/index?route=health&route=health&page=2');
  expect(response.status).toBe(200);
}, 30000);
