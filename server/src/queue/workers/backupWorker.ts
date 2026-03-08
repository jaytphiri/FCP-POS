import { Worker, Job } from 'bullmq';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import { QUEUE_BACKUP, BackupJobData } from '../queues';
import { newRedisConnection } from '../../utils/redis';
import { childLogger } from '../../utils/logger';
import { config } from '../../utils/config';
import prisma from '../../utils/db';

const log = childLogger('backupWorker');
const execAsync = promisify(exec);

export function startBackupWorker() {
  const worker = new Worker<BackupJobData>(
    QUEUE_BACKUP,
    async (job: Job<BackupJobData>) => {
      const startMs = Date.now();
      log.info({ jobId: job.id, triggeredBy: job.data.triggeredBy }, 'Starting database backup');

      const backupDir = path.resolve(config.backup.dir);
      fs.mkdirSync(backupDir, { recursive: true });

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const filename  = `pharmacy-backup-${timestamp}.pgdump`;
      const filepath  = path.join(backupDir, filename);

      let status: 'SUCCESS' | 'FAILED' = 'SUCCESS';
      let errorMsg: string | undefined;
      let sizeBytes: bigint | undefined;

      try {
        // pg_dump outputs a custom-format archive (compressed, restorable)
        const dbUrl = config.database.url;
        await execAsync(`pg_dump "${dbUrl}" --format=custom --compress=9 --file="${filepath}"`);

        const stat = fs.statSync(filepath);
        sizeBytes  = BigInt(stat.size);

        // Prune old backups beyond retention window
        await pruneOldBackups(backupDir, config.backup.retentionDays);

        log.info({ filename, sizeBytes: stat.size }, 'Backup complete');
      } catch (err: any) {
        status   = 'FAILED';
        errorMsg = err.message;
        log.error({ err: err.message }, 'Backup failed');
      }

      // Record outcome in audit table
      await prisma.backupLog.create({
        data: {
          filename,
          sizeBytes,
          status,
          errorMsg,
          durationMs: Date.now() - startMs,
        },
      });

      if (status === 'FAILED') throw new Error(errorMsg);
      return { filename, sizeBytes: sizeBytes?.toString() };
    },
    {
      connection: newRedisConnection(),
      concurrency: 1,
    },
  );

  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err: err.message }, 'Backup job failed');
  });

  log.info('Backup worker started');
  return worker;
}

async function pruneOldBackups(backupDir: string, retentionDays: number) {
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const files  = fs.readdirSync(backupDir);
  for (const file of files) {
    if (!file.startsWith('pharmacy-backup-')) continue;
    const full = path.join(backupDir, file);
    const stat = fs.statSync(full);
    if (stat.mtimeMs < cutoff) {
      fs.unlinkSync(full);
      log.info({ file }, 'Pruned old backup');
    }
  }
}
