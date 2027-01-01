import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
} from 'node:crypto';
import { readFileSync } from 'node:fs';
import { link, open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { backupSets, databaseFile, settingsKeyFile } from '../backup/backup-set.ts';
import { exists } from '../backup/dump-request.ts';
import { ConfigurationError, readSetupConfiguration } from '../config.ts';
import { connect } from '../database/database.ts';
import { recover } from './recover.ts';
import { checkBackup, unpackDatabase, unpackPictures } from './unpack.ts';

type Environment = Readonly<Record<string, string | undefined>>;
type Command = (environment: Environment, given: string) => Promise<unknown>;

/** What the script on the server runs one after the other. Each returns what to print. */
export const commands: Readonly<Record<string, Command>> = {
  /** Two halves. The private one has to leave the server. */
  'create-key': async (_environment, directory) => {
    const names = ['backup-public-key.pem', 'backup-private-key.pem'] as const;
    const [publicPath, privatePath] = [join(directory, names[0]), join(directory, names[1])];
    // First, because backups begin with the public one, and without this one nobody could read them.
    if (await exists(privatePath)) {
      // A second name of the same key would stay when somebody deletes the first one.
      await rm(`${privatePath}.part`, { force: true });
    } else {
      const { privateKey } = generateKeyPairSync('x25519');
      await addWhole(privatePath, privateKey.export({ type: 'pkcs8', format: 'pem' }));
    }
    const publicKey = createPublicKey(readKey(privatePath));
    await addWhole(publicPath, publicKey.export({ type: 'spki', format: 'pem' }));
    return { created: names };
  },
  list: async (environment) => {
    const sets = await backupSets(need(environment, 'BACKUP_DIRECTORY'));
    return { backups: sets.map(({ name }) => name) };
  },
  check: async (environment, set) => {
    const directory = need(environment, 'BACKUP_DIRECTORY');
    return checkBackup(directory, await known(directory, set), readKeyFrom(environment));
  },
  'unpack-database': async (environment, set) => {
    const directory = need(environment, 'BACKUP_DIRECTORY');
    const target = need(environment, 'EXCHANGE_DIRECTORY');
    await unpackDatabase(directory, await known(directory, set), readKeyFrom(environment), target);
    return { unpacked: [databaseFile, settingsKeyFile] };
  },
  'unpack-pictures': async (environment, set) => {
    const directory = need(environment, 'BACKUP_DIRECTORY');
    const target = need(environment, 'MEDIA_DIRECTORY');
    return unpackPictures(directory, await known(directory, set), readKeyFrom(environment), target);
  },
  replay: async (environment, set) => {
    const directory = need(environment, 'BACKUP_DIRECTORY');
    const database = connect(readSetupConfiguration(environment).databaseUrl);
    try {
      return await recover(database, directory, await known(directory, set));
    } finally {
      await database.destroy();
    }
  },
};

function need(environment: Environment, name: string): string {
  const { [name]: value = '' } = environment;
  if (value === '') throw new ConfigurationError([name]);
  return value;
}

/** The name becomes part of a path, so only those that are there count. */
async function known(directory: string, given: string): Promise<string> {
  const sets = await backupSets(directory);
  const set = given === 'latest' ? sets.at(-1) : sets.find(({ name }) => name === given);
  if (set === undefined) throw new ConfigurationError([given], 'There is no such backup');
  return set.name;
}

function readKeyFrom(environment: Environment): KeyObject {
  return readKey(need(environment, 'BACKUP_PRIVATE_KEY_FILE'));
}

/** Whole or not at all. Never replaces a key, because nobody could read the older backups any more. */
async function addWhole(path: string, key: string | Buffer): Promise<void> {
  const unfinished = `${path}.part`;
  const file = await open(unfinished, 'w', 0o600);
  try {
    await file.writeFile(key);
    await file.sync();
  } finally {
    await file.close();
  }
  await link(unfinished, path);
  await rm(unfinished);
}

function readKey(path: string): KeyObject {
  try {
    const key = createPrivateKey(readFileSync(path));
    if (key.asymmetricKeyType === 'x25519') return key;
  } catch {
    // The reason could contain a part of the key.
  }
  throw new ConfigurationError(['BACKUP_PRIVATE_KEY_FILE']);
}
