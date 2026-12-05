import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';

import { env } from '../config/env.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { defaultReadinessDependencies, type ReadinessDependencies } from '../utils/healthChecks.js';

const readinessQuerySchema = z.object({
  verbose: z.enum(['true', 'false']).optional(),
});

export function createHealthRouter(
  dependencies: ReadinessDependencies = defaultReadinessDependencies,
): Router {
  const router = Router();

  router.get('/live', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      service: 'heron-referrals-api',
      instance: env.INSTANCE_ID,
      uptimeSeconds: Math.round(process.uptime() * 100) / 100,
      timestamp: new Date().toISOString(),
    });
  });

  router.get(
    '/ready',
    validateRequest({ query: readinessQuerySchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const [database, redis, minio] = await Promise.all([
          dependencies.checkDatabase(),
          dependencies.checkRedis(),
          dependencies.checkMinio(),
        ]);

        const allReady = database.status === 'up' && redis.status === 'up' && minio.status === 'up';
        const includeErrors = req.query.verbose !== 'false';

        const formatDependency = (dep: typeof database) =>
          includeErrors ? dep : { status: dep.status, latencyMs: dep.latencyMs };

        res.status(allReady ? 200 : 503).json({
          status: allReady ? 'ready' : 'not_ready',
          service: 'heron-referrals-api',
          instance: env.INSTANCE_ID,
          timestamp: new Date().toISOString(),
          dependencies: {
            database: formatDependency(database),
            redis: formatDependency(redis),
            minio: formatDependency(minio),
          },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
