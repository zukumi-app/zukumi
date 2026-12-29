import { createPublicKey, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { ConfigurationError, readSetupConfiguration } from '../config.ts';

const pathsSchema = z.object({
  BACKUP_DIRECTORY: z.string().min(1),
  MEDIA_DIRECTORY: z.string().min(1),
  EXCHANGE_DIRECTORY: z.string().min(1),
  STATUS_DIRECTORY: z.string().min(1),
  SETTINGS_KEY_FILE: z.string().min(1),
  BACKUP_PUBLIC_KEY_FILE: z.string().min(1),
});

export interface BackupConfiguration {
  readonly databaseUrl: string;
  readonly directory: string;
  readonly mediaDirectory: string;
  /** Shared with the container that has the tools of the database. */
  readonly exchangeDirectory: string;
  readonly statusDirectory: string;
  readonly settingsKeyPath: string;
  /** Backups are encrypted for whoever has the other half. */
  readonly publicKey: KeyObject;
}

type Environment = Readonly<Record<string, string | undefined>>;

export function readBackupConfiguration(environment: Environment): BackupConfiguration {
  const { databaseUrl } = readSetupConfiguration(environment);
  const values = parsePaths(environment);
  return {
    databaseUrl,
    directory: values.BACKUP_DIRECTORY,
    mediaDirectory: values.MEDIA_DIRECTORY,
    exchangeDirectory: values.EXCHANGE_DIRECTORY,
    statusDirectory: values.STATUS_DIRECTORY,
    settingsKeyPath: values.SETTINGS_KEY_FILE,
    publicKey: readPublicKey(values.BACKUP_PUBLIC_KEY_FILE),
  };
}

function parsePaths(environment: Environment): z.output<typeof pathsSchema> {
  const { success, data, error } = pathsSchema.safeParse(environment);
  if (success) return data;
  throw new ConfigurationError(error.issues.map(({ path }) => path.join('.')));
}

function readPublicKey(path: string): KeyObject {
  try {
    const key = createPublicKey(readFileSync(path));
    if (key.asymmetricKeyType === 'x25519') return key;
  } catch {
    // The reason could contain a part of the file.
  }
  throw new ConfigurationError(['BACKUP_PUBLIC_KEY_FILE']);
}
