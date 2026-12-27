import { createClock } from './clock.ts';
import { ConfigurationError } from './config.ts';
import { connect } from './database/database.ts';
import { BoardFiles } from './keeper/board-files.ts';
import { readKeeperConfiguration } from './keeper/configuration.ts';
import { keep } from './keeper/keep.ts';
import { createLogger, describeError } from './log.ts';

const logger = createLogger();
const ending = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    ending.abort();
  });
}

try {
  const { databaseUrl, mediaDirectory } = readKeeperConfiguration(process.env);
  const files = new BoardFiles(mediaDirectory);
  await files.check();
  const database = connect(databaseUrl);
  logger.log('keeper started');
  try {
    await keep({ database, files, clock: createClock(), logger }, ending.signal);
  } finally {
    await database.destroy();
  }
} catch (error) {
  const reason =
    error instanceof ConfigurationError
      ? { keys: error.keys, reason: error.reason }
      : describeError(error);
  logger.fatal('keeper failed', reason);
  process.exitCode = 1;
}
