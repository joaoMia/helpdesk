import type { RequestHandler } from 'express';
import type { PrismaClient } from '../../generated/prisma/client.js';
import type { AuthRuntime } from '../auth/auth.routes.js';
import { ApplicationError } from '../../shared/errors.js';
import { loadEnvironment } from '../../config/env.js';

const restricted = () =>
  new ApplicationError(
    'DEMO_RESTRICTED',
    403,
    'Esta ação não está disponível no ambiente demonstrativo.',
  );
const exceeded = () =>
  new ApplicationError(
    'DEMO_LIMIT',
    429,
    'Limite da demonstração atingido. Tente novamente mais tarde.',
  );

export function demoGuard(auth: AuthRuntime, db: PrismaClient): RequestHandler {
  const env = loadEnvironment();
  if (env.DEMO_MODE !== 'true') return (_req, _res, next) => next();
  return async (req, _res, next) => {
    try {
      if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
      if (
        /^\/(admin|services|categories|technicians|users)(\/|$)/.test(req.path)
      )
        throw restricted();
      if (
        /^\/(tickets|projects)\/[^/]+\/(retire|retirement|cancel)(\/|$)/.test(
          req.path,
        )
      )
        throw restricted();
      if (/^\/projects\/categories(\/|$)/.test(req.path)) throw restricted();
      if (!/^\/(tickets|projects)(\/|$)/.test(req.path)) return next();
      await new Promise<void>((resolve, reject) =>
        auth.http.origin(req, _res, (error) =>
          error ? reject(error) : resolve(),
        ),
      );
      await new Promise<void>((resolve, reject) =>
        auth.http.protect(req, _res, (error) =>
          error ? reject(error) : resolve(),
        ),
      );
      await new Promise<void>((resolve, reject) =>
        auth.http.authenticate()(req, _res, (error) =>
          error ? reject(error) : resolve(),
        ),
      );
      const session = req.identity!.sessionId;
      const bucket =
        req.method === 'POST' && /attachment|upload/i.test(req.path)
          ? 'attachments'
          : /comment|message|conversation/i.test(req.path)
            ? 'messages'
            : req.path === '/tickets'
              ? 'tickets'
              : req.path === '/projects'
                ? 'projects'
                : 'actions';
      const limits: Record<string, [number, number]> = {
        attachments: [8, 100],
        messages: [40, 500],
        tickets: [8, 100],
        projects: [5, 50],
        actions: [100, 1000],
      };
      const [sessionBase, globalBase] = limits[bucket]!;
      const perSession = Math.max(
        1,
        Math.floor(sessionBase * env.DEMO_DAILY_LIMIT_SCALE),
      );
      const global = Math.max(
        1,
        Math.floor(globalBase * env.DEMO_DAILY_LIMIT_SCALE),
      );
      if (bucket === 'attachments') {
        const size = Number(req.get('Content-Length'));
        if (
          !Number.isFinite(size) ||
          size < 1 ||
          size > env.ATTACHMENT_MAX_BYTES
        )
          throw new ApplicationError(
            'FILE_TOO_LARGE',
            413,
            'O arquivo demonstrativo deve ter até 3 MB.',
          );
        const name = req.query.name;
        if (typeof name !== 'string' || !/\.(png|jpe?g|txt)$/i.test(name))
          throw restricted();
      }
      const windowStart = new Date();
      windowStart.setUTCHours(0, 0, 0, 0);
      await db.$transaction(async (tx) => {
        for (const [scope, limit] of [
          [`session:${session}`, perSession],
          ['global', global],
        ] as const) {
          const updated =
            await tx.$executeRaw`INSERT INTO demo_usage (scope,bucket,window_start,used)
            VALUES (${scope},${bucket},${windowStart},1)
            ON CONFLICT (scope,bucket,window_start) DO UPDATE SET used=demo_usage.used+1
            WHERE demo_usage.used < ${limit}`;
          if (updated !== 1) throw exceeded();
        }
        if (bucket !== 'actions') {
          const lifetimeLimit = Math.max(
            1,
            Math.floor(globalBase * env.DEMO_DAILY_LIMIT_SCALE),
          );
          const lifetime =
            await tx.$executeRaw`INSERT INTO demo_usage (scope,bucket,window_start,used)
            VALUES ('global',${`total:${bucket}`},${new Date('2000-01-01T00:00:00.000Z')},1)
            ON CONFLICT (scope,bucket,window_start) DO UPDATE SET used=demo_usage.used+1
            WHERE demo_usage.used < ${lifetimeLimit}`;
          if (lifetime !== 1) throw exceeded();
        }
        if (bucket === 'attachments') {
          // A conversão de imagens pode ampliar o arquivo; reserve o teto validado.
          const size = env.ATTACHMENT_MAX_BYTES;
          const reserved =
            await tx.$executeRaw`INSERT INTO demo_usage (scope,bucket,window_start,used)
            VALUES ('global','storage',${new Date('2000-01-01T00:00:00.000Z')},${size})
            ON CONFLICT (scope,bucket,window_start) DO UPDATE SET used=demo_usage.used+${size}
            WHERE demo_usage.used + ${size} <= ${env.DEMO_STORAGE_MAX_BYTES}`;
          if (reserved !== 1) throw exceeded();
        }
      });
      next();
    } catch (error) {
      next(error);
    }
  };
}
