import { rm } from 'node:fs/promises';
import { createLogger, describeError } from './log.ts';
import { createPictureService } from './media/picture-service.ts';
import { ProcessCleaner } from './media/process-cleaner.ts';

/** As many as both servers together ran before. */
const processesAtOnce = 4;
const logger = createLogger();
const [socketPath = ''] = process.argv.slice(2);

try {
  if (socketPath === '') throw new Error('The path of the socket is missing');
  // Left behind if the container ended without a signal.
  await rm(socketPath, { force: true });
  const service = createPictureService(new ProcessCleaner(undefined, processesAtOnce), logger);
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => {
      service.close();
    });
  }
  service.listen(socketPath, () => {
    logger.log('listening');
  });
} catch (error) {
  logger.fatal('start failed', describeError(error));
  process.exitCode = 1;
}
