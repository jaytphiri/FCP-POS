import { Router, Request, Response } from 'express';
import prisma from '../utils/db';
import { redisHealthCheck } from '../utils/redis';
import { analyticsQueue, forecastQueue, backupQueue } from '../queue/queues';

const router = Router();

router.get('/', async (_req: Request, res: Response) => {
  const start = Date.now();

  const [dbOk, redisOk] = await Promise.all([
    prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
    redisHealthCheck(),
  ]);

  const [analyticsCount, forecastCount, backupCount] = await Promise.all([
    analyticsQueue.getJobCounts('active', 'waiting', 'failed'),
    forecastQueue.getJobCounts('active', 'waiting', 'failed'),
    backupQueue.getJobCounts('active', 'waiting', 'failed'),
  ]);

  const healthy = dbOk && redisOk;
  const latency = Date.now() - start;

  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'healthy' : 'degraded',
    latency_ms: latency,
    timestamp: new Date().toISOString(),
    services: {
      database: dbOk ? 'up' : 'down',
      redis: redisOk ? 'up' : 'down',
    },
    queues: {
      analytics: analyticsCount,
      forecast:  forecastCount,
      backup:    backupCount,
    },
    uptime_seconds: Math.floor(process.uptime()),
    memory_mb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
  });
});

// Kubernetes/Docker liveness probe (lightweight)
router.get('/live', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'alive' });
});

// Kubernetes/Docker readiness probe
router.get('/ready', async (_req: Request, res: Response) => {
  const dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  res.status(dbOk ? 200 : 503).json({ ready: dbOk });
});

export default router;
