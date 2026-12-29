import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { readBackupConfiguration } from './configuration.ts';

let directory: string;
let environment: Record<string, string>;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'zukumi-config-'));
  environment = {
    DATABASE_URL: 'postgres://backup@localhost/app',
    BACKUP_DIRECTORY: '/backups',
    MEDIA_DIRECTORY: '/media',
    EXCHANGE_DIRECTORY: '/exchange',
    STATUS_DIRECTORY: '/status',
    SETTINGS_KEY_FILE: '/credentials/settings-key',
    BACKUP_PUBLIC_KEY_FILE: join(directory, 'key.pem'),
  };
  return () => {
    rmSync(directory, { recursive: true });
  };
});

function storeKey(type: 'x25519' | 'ed25519'): void {
  const { publicKey } =
    type === 'x25519' ? generateKeyPairSync('x25519') : generateKeyPairSync('ed25519');
  writeFileSync(join(directory, 'key.pem'), publicKey.export({ type: 'spki', format: 'pem' }));
}

it('with everything given should read it', () => {
  storeKey('x25519');

  const configuration = readBackupConfiguration(environment);

  expect(configuration).toMatchObject({ directory: '/backups', statusDirectory: '/status' });
  expect(configuration.publicKey.type).toBe('public');
});

it('with a directory missing should name it', () => {
  storeKey('x25519');
  const incomplete = { ...environment, BACKUP_DIRECTORY: '' };

  expect(() => readBackupConfiguration(incomplete)).toThrow('BACKUP_DIRECTORY');
});

it('with a key for signatures should refuse it', () => {
  storeKey('ed25519');

  expect(() => readBackupConfiguration(environment)).toThrow('BACKUP_PUBLIC_KEY_FILE');
});

it('with something else than a key should refuse it without showing it', () => {
  writeFileSync(join(directory, 'key.pem'), 'secret');

  const read = () => readBackupConfiguration(environment);

  expect(read).toThrow('BACKUP_PUBLIC_KEY_FILE');
  expect(read).not.toThrow('secret');
});
