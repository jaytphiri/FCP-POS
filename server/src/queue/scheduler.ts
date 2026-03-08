/**
 * CRON SCHEDULER
 * Registers all recurring pipeline jobs.
 *
 *  01:00 daily  → Analytics aggregation for yesterday (all branches)
 *  02:00 daily  → Demand forecast + smart stock (all branches)
 *  03:00 daily  → Database backup
 *  Every 4h     → Expiry + reorder alert refresh (real-time feel)
 */
import cron from 'node-cron';
import prisma from '../utils/db';
import { enqueueAnalytics, enqueueForecast, enqueueBackup } from './queues';
import { runSmartStock } from '../pipeline/smartStock';
import { childLogger } from '../utils/logger';

const log = childLogger('scheduler');

function yesterday(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

async function getActiveBranches(): Promise<string[]> {
  const branches = await prisma.branch.findMany({
    where: { isActive: true },
    select: { id: true },
  });
  return branches.map((b) => b.id);
}

export function startScheduler() {
  // ── Daily analytics aggregation at 01:00 ─────────────────────────────────
  cron.schedule('0 1 * * *', async () => {
    log.info('Cron: daily analytics starting');
    try {
      const branches = await getActiveBranches();
      const date = yesterday();
      for (const branchId of branches) {
        await enqueueAnalytics(branchId, date);
      }
      log.info({ branches: branches.length, date }, 'Cron: analytics jobs enqueued');
    } catch (err: any) {
      log.error({ err: err.message }, 'Cron: analytics scheduling failed');
    }
  });

  // ── Demand forecast + smart stock at 02:00 ───────────────────────────────
  cron.schedule('0 2 * * *', async () => {
    log.info('Cron: demand forecast starting');
    try {
      const branches = await getActiveBranches();
      const date = today();
      for (const branchId of branches) {
        await enqueueForecast(branchId, date);
      }
      log.info({ branches: branches.length, date }, 'Cron: forecast jobs enqueued');
    } catch (err: any) {
      log.error({ err: err.message }, 'Cron: forecast scheduling failed');
    }
  });

  // ── Database backup at 03:00 ─────────────────────────────────────────────
  cron.schedule('0 3 * * *', async () => {
    log.info('Cron: database backup starting');
    try {
      await enqueueBackup('cron');
      log.info('Cron: backup job enqueued');
    } catch (err: any) {
      log.error({ err: err.message }, 'Cron: backup scheduling failed');
    }
  });

  // ── Smart stock refresh every 4 hours ────────────────────────────────────
  cron.schedule('0 */4 * * *', async () => {
    log.info('Cron: smart stock refresh starting');
    try {
      const branches = await getActiveBranches();
      for (const branchId of branches) {
        await runSmartStock(branchId);
      }
      log.info({ branches: branches.length }, 'Cron: smart stock refresh complete');
    } catch (err: any) {
      log.error({ err: err.message }, 'Cron: smart stock refresh failed');
    }
  });

  log.info('Cron scheduler started (analytics, forecast, backup, smart-stock)');
}
