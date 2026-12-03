import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

export function createDatabase(connectionString: string, schema = 'public') {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema))
    throw new Error('Schema de banco inválido.');
  const pooled = /^.+-pooler\./.test(new URL(connectionString).hostname);
  const adapter = new PrismaPg(
    {
      connectionString,
      max: process.env.VERCEL === '1' ? 1 : 4,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 10000,
      // Neon PgBouncer rejects search_path in the startup packet.
      ...(pooled ? {} : { options: `-c search_path=${schema},pg_catalog` }),
    },
    { schema },
  );
  // The adapter owns its pool. Never log the connection configuration.
  return new PrismaClient({ adapter, errorFormat: 'minimal' });
}
