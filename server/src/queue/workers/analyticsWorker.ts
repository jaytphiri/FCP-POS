import { Worker, Job } from 'bullmq';
import { QUEUE_ANALYTICS, AnalyticsJobData } from '../queues';
import { aggregateDailySales } from '../../pipeline/salesAggregator';
import { newRedisConnection } from '../../utils/redis';
import { childLogger } from '../../utils/logger';

const log = childLogger('analyticsWorker');

export function startAnalyticsWorker() {
  const worker = new Worker<AnalyticsJobData>(
    QUEUE_ANALYTICS,
    async (job: Job<AnalyticsJobData>) => {
      const { branchId, date } = job.data;
      log.info({ jobId: job.id, branchId, date }, 'Processing analytics job');

      const result = await aggregateDailySales(branchId, date);

      log.info(
        { jobId: job.id, branchId, date, revenue: result.totalRevenue },
        'Analytics job complete',
      );
      return result;
    },
    {
      connection: newRedisConnection(),
      concurrency: 2,
    },
  );

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err: err.message }, 'Analytics job failed');
  });

  worker.on('stalled', (jobId) => {
    log.warn({ jobId }, 'Analytics job stalled');
  });

  log.info('Analytics worker started');
  return worker;
}
