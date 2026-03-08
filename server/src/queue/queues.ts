import { Queue } from 'bullmq';
import { newRedisConnection } from '../utils/redis';
import { childLogger } from '../utils/logger';

const log = childLogger('queues');

const connection = newRedisConnection();

// ── Queue names ───────────────────────────────────────────────────────────────
export const QUEUE_ANALYTICS   = 'analytics';
export const QUEUE_FORECAST    = 'forecast';
export const QUEUE_ALERTS      = 'alerts';
export const QUEUE_BACKUP      = 'backup';

// ── Queue instances ───────────────────────────────────────────────────────────
export const analyticsQueue = new Queue(QUEUE_ANALYTICS, {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { count: 50 },
    removeOnFail: { count: 100 },
  },
});

export const forecastQueue = new Queue(QUEUE_FORECAST, {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 10000 },
    removeOnComplete: { count: 20 },
    removeOnFail: { count: 50 },
  },
});

export const alertsQueue = new Queue(QUEUE_ALERTS, {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'fixed', delay: 3000 },
    removeOnComplete: { count: 20 },
    removeOnFail: { count: 50 },
  },
});

export const backupQueue = new Queue(QUEUE_BACKUP, {
  connection,
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: 'fixed', delay: 60000 },
    removeOnComplete: { count: 10 },
    removeOnFail: { count: 20 },
  },
});

// ── Job type definitions ───────────────────────────────────────────────────────

export interface AnalyticsJobData {
  branchId: string;
  date: string; // YYYY-MM-DD
}

export interface ForecastJobData {
  branchId: string;
  date: string;
  productIds?: string[]; // optional subset; all products if omitted
}

export interface AlertsJobData {
  branchId: string;
}

export interface BackupJobData {
  triggeredBy?: 'cron' | 'manual';
}

// ── Enqueue helpers (called from scheduler and routes) ────────────────────────

export async function enqueueAnalytics(branchId: string, date: string) {
  return analyticsQueue.add(`snapshot:${branchId}:${date}`, { branchId, date });
}

export async function enqueueForecast(branchId: string, date: string) {
  return forecastQueue.add(`forecast:${branchId}:${date}`, { branchId, date });
}

export async function enqueueAlerts(branchId: string) {
  return alertsQueue.add(`alerts:${branchId}`, { branchId });
}

export async function enqueueBackup(triggeredBy: 'cron' | 'manual' = 'cron') {
  return backupQueue.add('backup', { triggeredBy });
}

log.info('BullMQ queues initialised');
