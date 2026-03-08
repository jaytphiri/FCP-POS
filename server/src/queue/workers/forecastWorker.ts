import { Worker, Job } from 'bullmq';
import { QUEUE_FORECAST, ForecastJobData } from '../queues';
import { runForecast } from '../../pipeline/forecasting';
import { runSmartStock } from '../../pipeline/smartStock';
import { newRedisConnection } from '../../utils/redis';
import { childLogger } from '../../utils/logger';

const log = childLogger('forecastWorker');

export function startForecastWorker() {
  const worker = new Worker<ForecastJobData>(
    QUEUE_FORECAST,
    async (job: Job<ForecastJobData>) => {
      const { branchId, date } = job.data;
      log.info({ jobId: job.id, branchId, date }, 'Processing forecast job');

      // Step 1: Compute demand forecasts
      const forecasted = await runForecast(branchId, date);

      // Step 2: Immediately run smart stock alerts from fresh forecasts
      const alerts = await runSmartStock(branchId);

      log.info({ jobId: job.id, branchId, forecasted, alerts }, 'Forecast + smart stock complete');
      return { forecasted, alerts };
    },
    {
      connection: newRedisConnection(),
      concurrency: 1, // forecasting is CPU-bound; limit parallelism
    },
  );

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err: err.message }, 'Forecast job failed');
  });

  log.info('Forecast worker started');
  return worker;
}
