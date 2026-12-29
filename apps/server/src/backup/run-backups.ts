import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import type { LoggerService } from '@nestjs/common';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { describeError } from '../log.ts';
import { moveRecords } from '../recovery/recovery-list.ts';
import { backupSets, placesIn } from './backup-set.ts';
import type { BackupConfiguration } from './configuration.ts';
import { exists, requestDump } from './dump-request.ts';
import { expireBackups } from './expire-backups.ts';
import { makeBackup } from './make-backup.ts';
import type { StatusFile } from './status.ts';

const hourMs = 60 * 60_000;
const pauseMs = 1000;
const retryMs = 30 * 60_000;
/** Somebody has asked for a backup right now. */
export const requestFile = 'backup.request';

export interface Backing {
  readonly database: Database;
  readonly configuration: Omit<BackupConfiguration, 'databaseUrl'>;
  readonly status: StatusFile;
  readonly clock: Clock;
  readonly logger: LoggerService;
  readonly dumpDatabase?: () => Promise<string>;
}

/**
 * Saves deletions every second and everything once an hour, until the signal comes. Neither waits
 * for the other, because a backup with many pictures takes long.
 */
export async function runBackups(backing: Backing, signal: AbortSignal): Promise<void> {
  let retryAt = new Date(0);
  await Promise.all([
    repeat(() => saveChanges(backing), signal),
    repeat(async () => {
      // In this order, so that whoever asks can tell by the time that the backup began afterwards.
      const isAsked = await takeRequest(backing);
      const now = backing.clock.now();
      if (!isAsked && (now < retryAt || !(await isBackupDue(backing, now)))) return;
      const isSaved = await backUp(backing, now);
      retryAt = isSaved ? now : new Date(now.getTime() + retryMs);
    }, signal),
  ]);
  // What the servers have done until they ended. A recovery stops them first.
  await saveChanges(backing);
}

async function repeat(work: () => Promise<void>, signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    await work();
    await pause(pauseMs, undefined, { signal }).catch((error: unknown) => {
      if (!signal.aborted) throw error;
    });
  }
}

async function saveChanges(backing: Backing): Promise<void> {
  const { database, configuration, status, clock, logger } = backing;
  try {
    const now = clock.now();
    await moveRecords(database, placesIn(configuration.directory).changes, now);
    await status.update({ changesSavedAt: now.toISOString() });
  } catch (error) {
    logger.error('deletions not saved', describeError(error));
  }
}

async function takeRequest({ configuration }: Backing): Promise<boolean> {
  const path = join(configuration.exchangeDirectory, requestFile);
  if (!(await exists(path))) return false;
  await rm(path, { force: true });
  return true;
}

/** Whether a full hour has begun since the last backup. A missed one is made up for at once. */
async function isBackupDue({ configuration }: Backing, now: Date): Promise<boolean> {
  const last = (await backupSets(configuration.directory)).at(-1);
  return last === undefined || hourOf(last.startedAt) < hourOf(now);
}

function hourOf(time: Date): number {
  return Math.floor(time.getTime() / hourMs);
}

/** Tells whether there is a new backup. */
async function backUp(backing: Backing, now: Date): Promise<boolean> {
  const { configuration, status, logger } = backing;
  const { directory, mediaDirectory, exchangeDirectory, settingsKeyPath, publicKey } =
    configuration;
  const dumpDatabase = backing.dumpDatabase ?? (() => requestDump(exchangeDirectory));
  try {
    const source = { dumpDatabase, mediaDirectory, settingsKeyPath };
    await makeBackup(source, directory, publicKey, now);
    logger.log('backup completed');
    await status.update({ lastBackupAt: now.toISOString(), failure: null, failedAt: null });
  } catch (error) {
    logger.error('backup failed', describeError(error));
    await noteFailure(backing, 'backup_failed', now);
    return false;
  }
  try {
    logger.log('old backups deleted', { ...(await expireBackups(directory, now)) });
  } catch (error) {
    // The new backup is sound, but the old ones stay longer than promised.
    logger.error('old backups not deleted', describeError(error));
    await noteFailure(backing, 'expiry_failed', now);
  }
  return true;
}

/** A full disk can keep even this from being written. Then the missing backup shows it. */
async function noteFailure({ status, logger }: Backing, failure: string, now: Date): Promise<void> {
  try {
    await status.update({ failure, failedAt: now.toISOString() });
  } catch (error) {
    logger.error('status not written', describeError(error));
  }
}
