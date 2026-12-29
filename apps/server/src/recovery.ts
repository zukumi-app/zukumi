import { ConfigurationError } from './config.ts';
import { createLogger, describeError } from './log.ts';
import { commands } from './recovery/commands.ts';
import { IncompleteBackup } from './recovery/unpack.ts';

const [name = '', given = 'latest'] = process.argv.slice(2);

try {
  const command = commands[name];
  if (command === undefined) {
    throw new ConfigurationError(Object.keys(commands), 'The first word has to be one of these');
  }
  const answer = await command(process.env, given);
  print(answer);
} catch (error) {
  if (error instanceof IncompleteBackup) print(error.checked);
  const reason =
    error instanceof ConfigurationError
      ? { keys: error.keys, reason: error.reason }
      : describeError(error);
  createLogger().fatal('recovery failed', reason);
  process.exitCode = 1;
}

function print(answer: unknown): void {
  process.stdout.write(`${JSON.stringify(answer, null, 2)}\n`);
}
