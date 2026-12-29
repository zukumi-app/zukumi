import { readBackupConfiguration, type BackupConfiguration } from './backup/configuration.ts';
import { requestBackup } from './backup/request-backup.ts';
import { runBackups } from './backup/run-backups.ts';
import { StatusFile } from './backup/status.ts';
import { createClock } from './clock.ts';
import { ConfigurationError } from './config.ts';
import { connect } from './database/database.ts';
import { createLogger, describeError } from './log.ts';

const logger = createLogger();

try {
  const configuration = readBackupConfiguration(process.env);
  if (process.argv[2] === 'now') {
    await requestBackup(configuration);
    logger.log('backup completed');
  } else {
    await keepRunning(configuration);
  }
} catch (error) {
  const reason =
    error instanceof ConfigurationError
      ? { keys: error.keys, reason: error.reason }
      : describeError(error);
  logger.fatal('backups ended', reason);
  process.exitCode = 1;
}

async function keepRunning({ databaseUrl, ...configuration }: BackupConfiguration): Promise<void> {
  const ending = new AbortController();
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => {
      ending.abort();
    });
  }
  const database = connect(databaseUrl);
  const status = new StatusFile(configuration.statusDirectory);
  logger.log('backups started');
  try {
    await runBackups(
      { database, configuration, status, clock: createClock(), logger },
      ending.signal,
    );
  } finally {
    await database.destroy();
  }
}
