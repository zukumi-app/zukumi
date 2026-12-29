import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import type { BackupConfiguration } from './configuration.ts';
import { requestFile } from './run-backups.ts';
import { StatusFile } from './status.ts';

const longestBackupMs = 2 * 60 * 60_000;

/**
 * Asks the process that is running already and waits for its answer. A backup that began earlier does
 * not count, because it lacks what was written last.
 */
export async function requestBackup(
  {
    exchangeDirectory,
    statusDirectory,
  }: Pick<BackupConfiguration, 'exchangeDirectory' | 'statusDirectory'>,
  pauseMs = 1000,
): Promise<void> {
  const status = new StatusFile(statusDirectory);
  const askedAt = new Date().toISOString();
  await writeFile(join(exchangeDirectory, requestFile), '');
  const endsAt = performance.now() + longestBackupMs;
  while (performance.now() < endsAt) {
    await pause(pauseMs);
    const { lastBackupAt, failure, failedAt } = await status.read();
    if (failedAt !== null && failedAt >= askedAt) throw new Error(failure ?? 'backup_failed');
    if (lastBackupAt !== null && lastBackupAt >= askedAt) return;
  }
  throw new Error('The backup takes too long');
}
