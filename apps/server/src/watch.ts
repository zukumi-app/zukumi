import { createClock } from './clock.ts';
import { ConfigurationError } from './config.ts';
import { createLogger, describeError } from './log.ts';
import { readWatchConfiguration, type WatchConfiguration } from './watch/configuration.ts';
import { keepWatch } from './watch/keep-watch.ts';
import { printOverview, readOverview } from './watch/overview.ts';
import { sendMessage } from './watch/send.ts';

const logger = createLogger();

const commands = new Map([
  ['status', showOverview],
  ['test-alarm', testAlarm],
]);

try {
  const configuration = readWatchConfiguration(process.env);
  const command = commands.get(process.argv[2] ?? '') ?? keepRunning;
  await command(configuration);
} catch (error) {
  const reason =
    error instanceof ConfigurationError
      ? { keys: error.keys, reason: error.reason }
      : describeError(error);
  logger.fatal('watch ended', reason);
  process.exitCode = 1;
}

async function showOverview({ statusDirectory }: WatchConfiguration): Promise<void> {
  const { text, isWell } = printOverview(await readOverview(statusDirectory), new Date());
  process.stdout.write(text);
  if (!isWell) process.exitCode = 1;
}

async function testAlarm({ alarms, page }: WatchConfiguration): Promise<void> {
  if (alarms === null) {
    throw new ConfigurationError(['ALARM_URL_FILE'], 'There is no address for alarms');
  }
  await sendMessage(alarms, { text: `Zukumi on ${page.host}\nTEST Alarms arrive here` });
  process.stdout.write('The test alarm was accepted. Check that it has arrived.\n');
}

async function keepRunning(configuration: WatchConfiguration): Promise<void> {
  const ending = new AbortController();
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => {
      ending.abort();
    });
  }
  logger.log('watch started');
  await keepWatch({ configuration, clock: createClock(), logger }, ending.signal);
}
