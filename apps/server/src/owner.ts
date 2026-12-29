import { idSchema } from '@zukumi/model';
import { AuditLog } from './audit/audit-log.ts';
import { createClock } from './clock.ts';
import { ConfigurationError, readSetupConfiguration } from './config.ts';
import { connect } from './database/database.ts';
import { makeFirstOwner, possibleOwners, type PossibleOwner } from './identity/first-owner.ts';
import { createLogger, describeError } from './log.ts';

/** Lists who could own the installation, or makes the given account its first owner. */
const [given] = process.argv.slice(2);

try {
  const database = connect(readSetupConfiguration(process.env).databaseUrl);
  try {
    if (given === undefined) {
      const people = await possibleOwners(database);
      process.stdout.write(people.map((person) => `${lineOf(person)}\n`).join(''));
    } else {
      await makeFirstOwner(database, new AuditLog(createClock()), idSchema.parse(given));
    }
  } finally {
    await database.destroy();
  }
} catch (error) {
  const reason =
    error instanceof ConfigurationError
      ? { keys: error.keys, reason: error.reason }
      : describeError(error);
  createLogger().fatal('nobody was made the owner', reason);
  process.exitCode = 1;
}

/**
 * People choose their names, so nothing in them may do anything to a terminal or look like another
 * column.
 */
function lineOf({ id, name, email, role, since }: PossibleOwner): string {
  const quotedName = JSON.stringify(name.replaceAll(/[\p{C}\s]+/gu, ' '));
  const day = since.toISOString().slice(0, 10);
  return [id, role, day, email ?? 'no verified address', quotedName].join('  ');
}
