import { afterEach, beforeEach, expect, it } from '@jest/globals';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { authTestDatabase } from './auth-database.js';
import { createApp } from '../../src/app.js';
import { AuthRepository } from '../../src/modules/auth/auth.repository.js';
import { AuthService } from '../../src/modules/auth/auth.service.js';
import { authRuntime } from '../../src/modules/auth/auth.routes.js';
import { authConfig } from '../../src/modules/auth/auth.config.js';
import { hashPassword } from '../../src/modules/auth/password.js';

const ids = {
  DEMO_REQUESTER_ID: 'de000000-0000-4000-8000-000000000001',
  DEMO_TECHNICIAN_ID: 'de000000-0000-4000-8000-000000000002',
  DEMO_ADMIN_ID: 'de000000-0000-4000-8000-000000000003',
};
const origin = 'http://127.0.0.1:5173';
let database: Awaited<ReturnType<typeof authTestDatabase>>;
const old = {
  DEMO_MODE: process.env.DEMO_MODE,
  ATTACHMENT_MAX_BYTES: process.env.ATTACHMENT_MAX_BYTES,
  ...Object.fromEntries(Object.keys(ids).map((key) => [key, process.env[key]])),
};

beforeEach(async () => {
  Object.assign(process.env, ids, {
    DEMO_MODE: 'true',
    ATTACHMENT_MAX_BYTES: '3145728',
  });
  database = await authTestDatabase();
  const hash = await hashPassword(randomBytes(32).toString('base64url'));
  for (const [role, id] of [
    ['REQUESTER', ids.DEMO_REQUESTER_ID],
    ['TECHNICIAN', ids.DEMO_TECHNICIAN_ID],
    ['ADMIN', ids.DEMO_ADMIN_ID],
  ] as const)
    await database.db.user.create({
      data: {
        id,
        role,
        name: role,
        email: `${role.toLowerCase()}@demo.invalid`,
        passwordHash: hash,
      },
    });
});
afterEach(async () => {
  await database.dispose();
  for (const [key, value] of Object.entries(old)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function setup() {
  const auth = authRuntime(
    new AuthService(
      new AuthRepository(database.db),
      authConfig(
        {
          AUTH_JWT_SECRET: randomBytes(32).toString('base64url'),
          AUTH_CSRF_SECRET: randomBytes(32).toString('base64url'),
          AUTH_ORIGINS: origin,
          AUTH_COOKIE_SECURE: 'false',
          AUTH_ALLOW_LOCAL_HTTP: 'true',
        },
        'test',
      ),
    ),
  );
  return request.agent(
    createApp(
      auth,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      database.db,
    ),
  );
}
async function csrf(agent: ReturnType<typeof setup>) {
  return (await agent.get('/auth/csrf').set('Origin', origin)).body
    .csrfToken as string;
}
it.each(['REQUESTER', 'TECHNICIAN', 'ADMIN'] as const)(
  'abre sessão normal para %s sem senha enviada pelo cliente',
  async (role) => {
    const agent = setup();
    const token = await csrf(agent);
    const response = await agent
      .post('/auth/demo')
      .set('Origin', origin)
      .set('X-CSRF-Token', token)
      .send({ role });
    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe(role);
    expect(response.headers['set-cookie']).toBeDefined();
    expect((await agent.get('/auth/me').set('Origin', origin)).status).toBe(
      200,
    );
  },
);
it('recusa escrita administrativa direta e cadastro convencional', async () => {
  const agent = setup();
  let token = await csrf(agent);
  expect(
    (
      await agent
        .post('/auth/demo')
        .set('Origin', origin)
        .set('X-CSRF-Token', token)
        .send({ role: 'ADMIN' })
    ).status,
  ).toBe(200);
  token = await csrf(agent);
  expect(
    (
      await agent
        .post('/admin/users')
        .set('Origin', origin)
        .set('X-CSRF-Token', token)
        .send({})
    ).status,
  ).toBe(403);
  expect(
    (
      await agent
        .post('/auth/register')
        .set('Origin', origin)
        .set('X-CSRF-Token', token)
        .send({})
    ).status,
  ).toBe(403);
  await agent
    .patch('/users/me')
    .set('Origin', origin)
    .set('X-CSRF-Token', token)
    .send({ name: 'Identidade alterada' })
    .expect(403);
  await agent
    .post('/tickets/00000000-0000-4000-8000-000000000000/retirement')
    .set('Origin', origin)
    .set('X-CSRF-Token', token)
    .send({})
    .expect(403);
  await agent
    .post('/projects/00000000-0000-4000-8000-000000000000/cancel')
    .set('Origin', origin)
    .set('X-CSRF-Token', token)
    .send({})
    .expect(403);
});
it('não registra rota de login demonstrativo quando desativado', async () => {
  process.env.DEMO_MODE = 'false';
  const agent = setup();
  const token = await csrf(agent);
  expect(
    (
      await agent
        .post('/auth/demo')
        .set('Origin', origin)
        .set('X-CSRF-Token', token)
        .send({ role: 'ADMIN' })
    ).status,
  ).toBe(404);
});
it('exige CSRF, protege a credencial e expira a sessão demonstrativa', async () => {
  const agent = setup();
  expect(
    (
      await agent
        .post('/auth/demo')
        .set('Origin', origin)
        .send({ role: 'ADMIN' })
    ).status,
  ).toBe(403);
  let token = await csrf(agent);
  expect(
    (
      await agent
        .post('/auth/demo')
        .set('Origin', origin)
        .set('X-CSRF-Token', token)
        .send({ role: 'ADMIN' })
    ).status,
  ).toBe(200);
  token = await csrf(agent);
  expect(
    (
      await agent
        .patch('/auth/change-password')
        .set('Origin', origin)
        .set('X-CSRF-Token', token)
        .send({})
    ).status,
  ).toBe(403);
  await database.db.authSession.updateMany({
    data: { expiresAt: new Date(Date.now() + 1200) },
  });
  await new Promise((resolve) => setTimeout(resolve, 1400));
  expect((await agent.get('/auth/me').set('Origin', origin)).status).toBe(401);
  token = await csrf(agent);
  expect(
    (
      await agent
        .post('/auth/refresh')
        .set('Origin', origin)
        .set('X-CSRF-Token', token)
        .send({})
    ).status,
  ).toBe(401);
});
it('aplica cotas no banco por sessão e para todo o ambiente', async () => {
  const agent = setup();
  let token = await csrf(agent);
  expect(
    (
      await agent
        .post('/auth/demo')
        .set('Origin', origin)
        .set('X-CSRF-Token', token)
        .send({ role: 'REQUESTER' })
    ).status,
  ).toBe(200);
  token = await csrf(agent);
  for (let i = 0; i < 8; i++)
    await agent
      .post('/tickets')
      .set('Origin', origin)
      .set('X-CSRF-Token', token)
      .send({})
      .expect(404);
  await agent
    .post('/tickets')
    .set('Origin', origin)
    .set('X-CSRF-Token', token)
    .send({})
    .expect(429);
  expect(
    await database.db.$queryRaw<
      { used: number }[]
    >`SELECT used FROM demo_usage WHERE scope='global' AND bucket='tickets'`,
  ).toEqual([{ used: 8 }]);
});
it('recusa formatos indevidos e anexos maiores que a cota antes do armazenamento', async () => {
  process.env.ATTACHMENT_MAX_BYTES = '1024';
  const agent = setup();
  let token = await csrf(agent);
  await agent
    .post('/auth/demo')
    .set('Origin', origin)
    .set('X-CSRF-Token', token)
    .send({ role: 'REQUESTER' })
    .expect(200);
  token = await csrf(agent);
  await agent
    .post('/tickets/opening-uploads?name=perigo.exe')
    .set('Origin', origin)
    .set('X-CSRF-Token', token)
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.from('teste'))
    .expect(403);
  await agent
    .post('/tickets/opening-uploads?name=exemplo.txt')
    .set('Origin', origin)
    .set('X-CSRF-Token', token)
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.alloc(1025))
    .expect(413);
  expect(
    await database.db.$queryRaw<
      { used: number }[]
    >`SELECT used FROM demo_usage WHERE scope='global' AND bucket='storage'`,
  ).toEqual([]);
});
it('não aceita HTTPS alegado em cabeçalho de proxy fora da Vercel', async () => {
  const auth = authRuntime(
    new AuthService(
      new AuthRepository(database.db),
      authConfig(
        {
          AUTH_JWT_SECRET: randomBytes(32).toString('base64url'),
          AUTH_CSRF_SECRET: randomBytes(32).toString('base64url'),
          AUTH_ORIGINS: 'https://helpdesk.example.invalid',
          AUTH_COOKIE_SECURE: 'true',
          AUTH_ALLOW_LOCAL_HTTP: 'false',
        },
        'production',
      ),
    ),
  );
  const app = createApp(auth);
  await request(app)
    .get('/auth/csrf')
    .set('Origin', 'https://helpdesk.example.invalid')
    .set('X-Forwarded-Proto', 'https')
    .expect(403);
});
