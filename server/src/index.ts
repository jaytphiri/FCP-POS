import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createServer } from 'http';
import path from 'path';

import { config, APP_ROOT } from './utils/config';
import { logger } from './utils/logger';
import { redis } from './utils/redis';
import { initSocket, notifyDispenseToOTC, notifyDispenseCompleted, notifyDispenseCancelled, notifyStockUpdate } from './socket';
import { startAnalyticsWorker } from './queue/workers/analyticsWorker';
import { startForecastWorker } from './queue/workers/forecastWorker';
import { startBackupWorker } from './queue/workers/backupWorker';
import { startScheduler } from './queue/scheduler';
import { errorHandler } from './middleware/errorHandler';
import { apiLimiter, authLimiter, reportLimiter } from './middleware/rateLimiter';

import authRoutes       from './routes/auth';
import userRoutes       from './routes/users';
import branchRoutes     from './routes/branches';
import productRoutes    from './routes/products';
import inventoryRoutes  from './routes/inventory';
import salesRoutes      from './routes/sales';
import dispenseRoutes   from './routes/dispense';
import stocktakeRoutes  from './routes/stocktake';
import reportRoutes     from './routes/reports';
import daySessionRoutes from './routes/daySession';
import analyticsRoutes  from './routes/analytics';
import supplierRoutes   from './routes/suppliers';
import healthRoutes     from './routes/health';

const app        = express();
const httpServer = createServer(app);

// ── Security headers ─────────────────────────────────────────────────────────
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false, // managed by client
  }),
);

// ── CORS ─────────────────────────────────────────────────────────────────────
app.use(
  cors({
    origin: config.corsOrigin === '*' ? '*' : config.corsOrigin.split(','),
    credentials: true,
  }),
);

// ── Body parsing ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// ── Request logger (production) ───────────────────────────────────────────────
if (config.isProd) {
  app.use((req, _res, next) => {
    logger.info({ method: req.method, path: req.path, ip: req.ip }, 'req');
    next();
  });
}

// ── Rate limiting ─────────────────────────────────────────────────────────────
app.use('/api/', apiLimiter);
app.use('/api/auth/', authLimiter);
app.use('/api/reports/', reportLimiter);
app.use('/api/analytics/', reportLimiter);

// ── API Routes ────────────────────────────────────────────────────────────────
app.use('/api/health',       healthRoutes);
app.use('/api/auth',         authRoutes);
app.use('/api/users',        userRoutes);
app.use('/api/branches',     branchRoutes);
app.use('/api/products',     productRoutes);
app.use('/api/inventory',    inventoryRoutes);
app.use('/api/sales',        salesRoutes);
app.use('/api/dispense',     dispenseRoutes);
app.use('/api/stocktake',    stocktakeRoutes);
app.use('/api/reports',      reportRoutes);
app.use('/api/day-session',  daySessionRoutes);
app.use('/api/analytics',    analyticsRoutes);
app.use('/api/suppliers',    supplierRoutes);

// ── Public config endpoint ────────────────────────────────────────────────────
app.get('/api/config', (_req, res) => {
  res.json({
    currency: config.currency,
    tax: config.tax,
    receipt: config.receipt,
    maxCashierDiscount: config.maxCashierDiscount,
  });
});

// ── Serve built client ────────────────────────────────────────────────────────
const isPkg = !!(process as any).pkg;
// pkg exe  → next to exe in public/
// Docker   → /app/public (copied by Dockerfile)
// Dev      → ../../client/dist (local vite build)
const clientBuild = isPkg
  ? path.join(APP_ROOT, 'public')
  : config.isProd
    ? path.join(__dirname, '../public')
    : path.join(__dirname, '../../client/dist');
app.use(express.static(clientBuild));
app.get('*', (_req, res) => res.sendFile(path.join(clientBuild, 'index.html')));

// ── Global error handler (MUST be last middleware) ────────────────────────────
app.use(errorHandler);

// ── WebSocket ─────────────────────────────────────────────────────────────────
initSocket(httpServer);
app.set('notifyDispenseToOTC',      notifyDispenseToOTC);
app.set('notifyDispenseCompleted',  notifyDispenseCompleted);
app.set('notifyDispenseCancelled',  notifyDispenseCancelled);
app.set('notifyStockUpdate',        notifyStockUpdate);

// ── Start BullMQ workers ──────────────────────────────────────────────────────
startAnalyticsWorker();
startForecastWorker();
startBackupWorker();

// ── Start cron scheduler ──────────────────────────────────────────────────────
startScheduler();

// ── Start HTTP server ─────────────────────────────────────────────────────────
httpServer.listen(config.port, config.host, () => {
  logger.info(
    { host: config.host, port: config.port, env: config.nodeEnv },
    'Pharmacy POS Server started',
  );
});

// ── Graceful shutdown ─────────────────────────────────────────────────────────
async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down gracefully...');
  httpServer.close(async () => {
    try {
      await redis.quit();
      logger.info('Shutdown complete');
      process.exit(0);
    } catch {
      process.exit(1);
    }
  });

  // Force exit after 10 seconds
  setTimeout(() => {
    logger.warn('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled promise rejection');
});

export { app, httpServer };
