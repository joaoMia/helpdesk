import pg from 'pg';
import { loadEnvironment } from '../src/config/env.js';

async function run() {
  const env = loadEnvironment();
  if (
    process.argv.length !== 4 ||
    process.argv[2] !== '--confirm' ||
    process.argv[3] !== 'restore:helpdesk_demo' ||
    env.DEMO_MODE !== 'true'
  )
    throw new Error(
      'Restauração recusada: confirme explicitamente o banco demonstrativo.',
    );
  const url = new URL(env.DIRECT_DATABASE_URL ?? '');
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    decodeURIComponent(url.pathname) !== '/helpdesk_demo' ||
    url.searchParams.has('schema')
  )
    throw new Error(
      'Restauração recusada: URL direta deve apontar para helpdesk_demo/public.',
    );
  const client = new pg.Client({
    connectionString: env.DIRECT_DATABASE_URL,
    connectionTimeoutMillis: 5000,
  });
  try {
    await client.connect();
    await client.query('BEGIN');
    const target = await client.query<{ database: string; schema: string }>(
      'SELECT current_database() AS database, current_schema() AS schema',
    );
    if (
      target.rows[0]?.database !== 'helpdesk_demo' ||
      target.rows[0].schema !== 'public'
    )
      throw new Error('Identidade do banco não confirmada.');
    const accounts = await client.query<{ id: string; role: string }>(
      'SELECT id, role::text AS role FROM users',
    );
    const expected = new Map([
      [env.DEMO_REQUESTER_ID, 'REQUESTER'],
      [env.DEMO_TECHNICIAN_ID, 'TECHNICIAN'],
      [env.DEMO_ADMIN_ID, 'ADMIN'],
    ]);
    if (
      accounts.rows.length !== 3 ||
      accounts.rows.some((row) => expected.get(row.id) !== row.role)
    )
      throw new Error('Contas inesperadas; restauração recusada.');
    await client.query('DROP SCHEMA public CASCADE');
    await client.query('CREATE SCHEMA public');
    await client.query('COMMIT');
    console.log(
      'Schema demonstrativo esvaziado. Aplique migrations e execute o provisionamento manualmente.',
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}
void run().catch(() => {
  console.error(
    'Restauração recusada ou não confirmada. Nenhum outro banco deve ser utilizado.',
  );
  process.exitCode = 1;
});
