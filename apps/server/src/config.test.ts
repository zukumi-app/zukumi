import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ConfigurationError, readConfiguration, readSetupConfiguration } from './config.ts';

const local = {
  ZUKUMI_ENV: 'local',
  DATABASE_URL: 'postgres://app@localhost:5432/app',
  PUBLIC_ORIGIN: 'http://127.0.0.1:7440',
  VALKEY_URL: 'redis://localhost:6379',
  MEDIA_DIRECTORY: '/media',
  SETTINGS_KEY_FILE: '',
};
const key = 'c0ffee01'.repeat(8);
let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'zukumi-config-'));
  local.SETTINGS_KEY_FILE = join(directory, 'settings-key');
  writeFileSync(local.SETTINGS_KEY_FILE, `${key}\n`);
});

afterEach(() => {
  rmSync(directory, { recursive: true });
});

it('with only the required values should listen on the loopback address', () => {
  const configuration = readConfiguration(local);

  expect(configuration).toEqual({
    host: '127.0.0.1',
    port: 3000,
    databaseUrl: local.DATABASE_URL,
    busUrl: local.VALKEY_URL,
    mediaDirectory: local.MEDIA_DIRECTORY,
    publicOrigin: new URL(local.PUBLIC_ORIGIN),
    requestsPerMinute: 300,
    settingsKey: Buffer.from(key, 'hex'),
    timeOffsetMs: 0,
    stopAt: null,
  });
});

it.each([
  ['the environment production', { ZUKUMI_ENV: 'production' }, 'ZUKUMI_ENV'],
  ['no environment', { ZUKUMI_ENV: undefined }, 'ZUKUMI_ENV'],
  ['no environment but NODE_ENV set', { ZUKUMI_ENV: undefined, NODE_ENV: 'test' }, 'ZUKUMI_ENV'],
  ['a public address', { PUBLIC_ORIGIN: 'https://board.example.org' }, 'PUBLIC_ORIGIN'],
  [
    'an address that only starts like a loopback one',
    { PUBLIC_ORIGIN: 'http://127.0.0.1.example.org' },
    'PUBLIC_ORIGIN',
  ],
])('ZUG-02 AK2: with %s should refuse the demo sign-in', (_case, changes, refusedKey) => {
  const read = () => readConfiguration({ ...local, ...changes });

  expect(read).toThrow(
    `The demo sign-in only starts in a local or test environment on a loopback address: ${refusedKey}`,
  );
});

it.each(['http://localhost:7440', 'http://[::1]:7440', 'https://localhost'])(
  'ZUG-02 AK2: with the loopback address %s should start',
  (origin) => {
    const configuration = readConfiguration({ ...local, PUBLIC_ORIGIN: origin });

    expect(configuration.publicOrigin.origin).toBe(origin);
  },
);

it.each([
  ['a time offset', 'TEST_TIME_OFFSET_MS', '1000'],
  ['a place to stop at', 'TEST_STOP_AT', 'reveal.claimed'],
])('with %s outside of tests should refuse to start', (_case, refusedKey, value) => {
  const read = () => readConfiguration({ ...local, [refusedKey]: value });

  expect(read).toThrow(`Only allowed in tests: ${refusedKey}`);
});

it('with the environment test should allow one person ten times the requests', () => {
  const configuration = readConfiguration({ ...local, ZUKUMI_ENV: 'test' });

  expect(configuration.requestsPerMinute).toBe(3000);
});

it('ZUS-06 AK1: with a place for the files of other versions should tell it to server and setup', () => {
  const environment = { ...local, WEB_FILES_DIRECTORY: '/web-files' };

  expect(readConfiguration(environment).webFilesDirectory).toBe('/web-files');
  expect(readSetupConfiguration(environment).webFilesDirectory).toBe('/web-files');
});

it('with password files should add their content to the addresses', () => {
  const file = join(directory, 'password');
  writeFileSync(file, 'p@ss/word\n');

  const configuration = readConfiguration({
    ...local,
    DATABASE_PASSWORD_FILE: file,
    VALKEY_PASSWORD_FILE: file,
  });

  expect(configuration.databaseUrl).toBe('postgres://app:p%40ss%2Fword@localhost:5432/app');
  expect(configuration.busUrl).toBe('redis://:p%40ss%2Fword@localhost:6379');
});

it('with invalid values should name every key once and never a value', () => {
  const read = () =>
    readConfiguration({
      ZUKUMI_ENV: 'secret-environment',
      PORT: 'secret-port',
      DATABASE_URL: 'secret-address',
      PUBLIC_ORIGIN: 'http://127.0.0.1:7440/secret-path',
    });

  expect(read).toThrow(
    new ConfigurationError([
      'DATABASE_URL',
      'ZUKUMI_ENV (local, test, production)',
      'PORT',
      'PUBLIC_ORIGIN',
      'VALKEY_URL',
      'MEDIA_DIRECTORY',
      'SETTINGS_KEY_FILE',
    ]),
  );
  expect(read).not.toThrow(/secret/);
});

it.each([
  ['too short', 'c0ffee'],
  ['no number', 'secret words'.repeat(6).slice(0, 64)],
  ['empty', ''],
])('BAR-09 AK3: with a key for the settings that is %s should not start', (_case, content) => {
  writeFileSync(local.SETTINGS_KEY_FILE, content);

  const read = () => readConfiguration(local);

  expect(read).toThrow(new ConfigurationError(['SETTINGS_KEY_FILE']));
});

it('with an unreadable password file should name the key and not the path', () => {
  const read = () =>
    readConfiguration({ ...local, DATABASE_PASSWORD_FILE: join(directory, 'missing') });

  expect(read).toThrow('Invalid configuration: DATABASE_PASSWORD_FILE');
  expect(read).not.toThrow(/missing/);
});

it.each([
  ['local', { hasDemoContent: true, hasDemoLinks: true, hasDemoAreas: true, hasTestPeople: false }],
  ['test', { hasDemoContent: true, hasDemoLinks: false, hasDemoAreas: false, hasTestPeople: true }],
  [
    'production',
    { hasDemoContent: false, hasDemoLinks: false, hasDemoAreas: false, hasTestPeople: false },
  ],
  [
    undefined,
    { hasDemoContent: false, hasDemoLinks: false, hasDemoAreas: false, hasTestPeople: false },
  ],
])('BRD-07 AK1: with the environment %s should decide about demo content', (name, expected) => {
  const configuration = readSetupConfiguration({ ...local, ZUKUMI_ENV: name });

  expect(configuration).toEqual({
    databaseUrl: local.DATABASE_URL,
    rolePasswords: [],
    auditMonths: 12,
    ...expected,
  });
});

it.each(['0', '13', '1.5', 'long'])(
  'VWC-05 AK2: with %s months for the audit log should name the key and not start',
  (months) => {
    expect(() => readSetupConfiguration({ ...local, AUDIT_MONTHS: months })).toThrow(
      'AUDIT_MONTHS',
    );
  },
);

it('VWC-05 AK2: with fewer months for the audit log should take them', () => {
  expect(readSetupConfiguration({ ...local, AUDIT_MONTHS: '3' }).auditMonths).toBe(3);
});

it('with passwords for roles should read them from their files', () => {
  const [application, keeper] = [join(directory, 'application'), join(directory, 'keeper')];
  writeFileSync(application, 'p@ss/word\n');
  writeFileSync(keeper, 'another one\n');

  const { rolePasswords } = readSetupConfiguration({
    ...local,
    APPLICATION_PASSWORD_FILE: application,
    KEEPER_PASSWORD_FILE: keeper,
  });

  expect(rolePasswords).toEqual([
    ['zukumi_app', 'p@ss/word'],
    ['zukumi_keeper', 'another one'],
  ]);
});
