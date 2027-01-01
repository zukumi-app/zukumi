import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { usualClaims } from './identity/claim-names.ts';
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

const providerSecret = randomUUID();

function provider(
  changes: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  const file = join(directory, 'client');
  writeFileSync(file, `${providerSecret}\n`);
  return {
    ...local,
    ZUKUMI_ENV: 'production',
    PUBLIC_ORIGIN: 'https://board.example.org',
    OIDC_ISSUER: 'https://id.example.org/realms/club',
    OIDC_CLIENT_ID: 'zukumi',
    OIDC_CLIENT_SECRET_FILE: file,
    ...changes,
  };
}

it('ZUG-01: with a provider should start in production and on a public address', () => {
  const { oidc, publicOrigin } = readConfiguration(
    provider({ OIDC_GROUP: 'boards', OIDC_ADMIN_GROUP: 'admins' }),
  );

  expect(publicOrigin.origin).toBe('https://board.example.org');
  expect(oidc).toEqual({
    issuer: new URL('https://id.example.org/realms/club'),
    clientId: 'zukumi',
    clientSecret: providerSecret,
    admittedGroup: 'boards',
    adminGroup: 'admins',
    claims: usualClaims,
    scopes: [],
    picture: { from: 'claim', claim: 'picture', hosts: ['id.example.org'] },
  });
});

it('ZUG-01: with other names for claims and further scopes should pass them on', () => {
  const { oidc } = readConfiguration(
    provider({
      ...{ OIDC_GROUP_CLAIM: 'roles', OIDC_NAME_CLAIM: 'label', OIDC_EMAIL_CLAIM: 'contact' },
      ...{ OIDC_EMAIL_VERIFIED_CLAIM: 'is_checked', OIDC_SCOPES: ' offline_access  groups ' },
    }),
  );

  expect(oidc).toMatchObject({
    claims: { groups: 'roles', name: 'label', email: 'contact', emailVerified: 'is_checked' },
    scopes: ['offline_access', 'groups'],
  });
});

const photos = 'https://photos.example.org/me/photo';

it.each([
  [
    'at a provider with a port of its own',
    { OIDC_ISSUER: 'https://id.example.org:8443' },
    { from: 'claim', claim: 'picture', hosts: ['id.example.org:8443'] },
  ],
  ['switched off', { OIDC_PICTURE: 'off' }, null],
  ['at a fixed address', { OIDC_PICTURE_URL: photos }, { from: 'address', url: new URL(photos) }],
  [
    'in another claim and on other hosts',
    { OIDC_PICTURE_CLAIM: 'avatar', OIDC_PICTURE_HOSTS: 'a.example.org, B.example.org' },
    { from: 'claim', claim: 'avatar', hosts: ['a.example.org', 'b.example.org'] },
  ],
])(
  'ZUG-01: with pictures of people %s should say where they come from',
  (_case, given, picture) => {
    expect(readConfiguration(provider(given)).oidc?.picture).toEqual(picture);
  },
);

it.each([
  ['no pictures but an address', { OIDC_PICTURE: 'off', OIDC_PICTURE_URL: photos }],
  ['no pictures but a claim', { OIDC_PICTURE: 'off', OIDC_PICTURE_CLAIM: 'avatar' }],
  ['an address and hosts', { OIDC_PICTURE_URL: photos, OIDC_PICTURE_HOSTS: 'a.example.org' }],
  ['an address without HTTPS', { OIDC_PICTURE_URL: 'http://photos.example.org' }],
  ['a password in the address', { OIDC_PICTURE_URL: `https://me:${providerSecret}@example.org` }],
  ['something other than off', { OIDC_PICTURE: 'claim' }],
  ['a host with a path', { OIDC_PICTURE_HOSTS: 'a.example.org/photos' }],
  ['no host', { OIDC_PICTURE_HOSTS: '' }],
])('ZUG-01: with %s should not start', (_case, given) => {
  const read = () => readConfiguration(provider(given));

  expect(read).toThrow(ConfigurationError);
  expect(read).toThrow('OIDC_PICTURE');
  expect(read).not.toThrow(providerSecret);
});

it.each([
  ['no address of the provider', { OIDC_ISSUER: undefined }, 'OIDC_ISSUER'],
  ['no name of the client', { OIDC_CLIENT_ID: undefined }, 'OIDC_CLIENT_ID'],
  ['no secret', { OIDC_CLIENT_SECRET_FILE: undefined }, 'OIDC_CLIENT_SECRET_FILE'],
  [
    'another address and no word on what verifies it',
    { OIDC_EMAIL_CLAIM: 'contact' },
    'OIDC_EMAIL_VERIFIED_CLAIM',
  ],
  [
    'pictures but no provider',
    {
      OIDC_ISSUER: undefined,
      OIDC_CLIENT_ID: undefined,
      OIDC_CLIENT_SECRET_FILE: undefined,
      OIDC_PICTURE: 'off',
    },
    'OIDC_ISSUER',
  ],
  ['a provider without HTTPS', { OIDC_ISSUER: 'http://id.example.org' }, 'OIDC_ISSUER'],
  ['a local provider without HTTPS', { OIDC_ISSUER: 'http://localhost:8080' }, 'OIDC_ISSUER'],
  ['a public address without HTTPS', { PUBLIC_ORIGIN: 'http://example.org' }, 'PUBLIC_ORIGIN'],
  ['a public address and the environment local', { ZUKUMI_ENV: 'local' }, 'ZUKUMI_ENV'],
  ['a public address and the environment test', { ZUKUMI_ENV: 'test' }, 'ZUKUMI_ENV'],
])('ZUG-01: with %s should not start and name the key', (_case, changes, named) => {
  const read = () => readConfiguration(provider(changes));

  expect(read).toThrow(ConfigurationError);
  expect(read).toThrow(named);
  expect(read).not.toThrow(providerSecret);
});

it('ZUG-01: with a provider and the own machine as address should do without HTTPS there', () => {
  const { publicOrigin } = readConfiguration(provider({ PUBLIC_ORIGIN: local.PUBLIC_ORIGIN }));

  expect(publicOrigin.origin).toBe(local.PUBLIC_ORIGIN);
});

it('VWC-08 AK3: with an address for the first owner should pass it to the setup', () => {
  const setup = readSetupConfiguration({ ...local, FIRST_OWNER_EMAIL: 'mira@example.org' });

  expect(setup.firstOwnerEmail).toBe('mira@example.org');
});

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

it('B9: with a container for pictures should tell the server where it is', () => {
  const configuration = readConfiguration({ ...local, PICTURE_SOCKET: '/pictures/socket' });

  expect(configuration.pictureSocket).toBe('/pictures/socket');
});

it('with a password for the role that makes backups should read it from its file', () => {
  const path = join(directory, 'backup');
  writeFileSync(path, 'for backups\n');

  const { rolePasswords } = readSetupConfiguration({ ...local, BACKUP_PASSWORD_FILE: path });

  expect(rolePasswords).toEqual([['zukumi_backup', 'for backups']]);
});

const mailPassword = randomUUID();

function mailing(
  changes: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  const file = join(directory, 'mail-password');
  writeFileSync(file, `${mailPassword}\n`);
  return {
    ...local,
    MAIL_URL: 'smtps://boards@mail.example.org',
    MAIL_PASSWORD_FILE: file,
    MAIL_FROM: 'boards@example.org',
    ...changes,
  };
}

it.each([
  ['smtps://boards@mail.example.org', { host: 'mail.example.org', port: 465 }],
  ['smtps://boards@mail.example.org:465/', { host: 'mail.example.org', port: 465 }],
  ['smtps://boards@[2001:db8::7]', { host: '2001:db8::7', port: 465 }],
  ['smtp://boards@mail.example.org:587', { host: 'mail.example.org', port: 587 }],
  ['smtp://boards%40example.org@192.0.2.7', { port: 587, user: 'boards@example.org' }],
])('with the mail server %s should say how to reach it', (url, server) => {
  const { mail } = readConfiguration(mailing({ MAIL_URL: url }));

  expect(mail).toMatchObject({
    server: {
      ...{ user: 'boards', password: mailPassword, isSecureAtOnce: server.port === 465 },
      ...server,
    },
    from: 'boards@example.org',
  });
});

it.each(['MAIL_URL', 'MAIL_PASSWORD_FILE', 'MAIL_FROM'])(
  'with settings for mail but without %s should refuse to start',
  (missing) => {
    const read = () => readConfiguration(mailing({ [missing]: undefined }));

    expect(read).toThrow(`Needed for sending mail: ${missing}`);
  },
);

it.each([
  ['no name', { MAIL_URL: 'smtps://mail.example.org' }],
  ['a name that cannot be read', { MAIL_URL: 'smtps://hidden-word%E0@mail.example.org' }],
  ['another protocol', { MAIL_URL: 'https://hidden-word@mail.example.org' }],
  ['the port for unencrypted mail', { MAIL_URL: 'smtp://hidden-word@mail.example.org:25' }],
  ['the port of the other protocol', { MAIL_URL: 'smtp://hidden-word@mail.example.org:465' }],
  ['a path', { MAIL_URL: 'smtps://boards@mail.example.org/hidden-word' }],
  ['a switch', { MAIL_URL: 'smtps://boards@mail.example.org?hidden-word=1' }],
  ['a host that is none', { MAIL_URL: 'smtps://boards@hidden_word!' }],
  ['a sender with a name', { MAIL_FROM: 'hidden-word <boards@example.org>' }],
  ['a missing password file', { MAIL_PASSWORD_FILE: '/hidden-word' }],
])('with %s for mail should refuse to start without showing the value', (_case, changes) => {
  const [refusedKey] = Object.keys(changes);
  const read = () => readConfiguration(mailing(changes));

  expect(read).toThrow(ConfigurationError);
  expect(read).toThrow(String(refusedKey));
  expect(read).not.toThrow(/hidden.word/);
});

it('with a password in the address for mail should refuse to start without showing it', () => {
  const url = new URL('smtps://boards@mail.example.org');
  url.password = mailPassword;
  const read = () => readConfiguration(mailing({ MAIL_URL: url.href }));

  expect(read).toThrow('The password belongs in MAIL_PASSWORD_FILE: MAIL_URL');
  expect(read).not.toThrow(mailPassword);
});

it('with an empty password file for mail should refuse to start', () => {
  const environment = mailing();
  writeFileSync(String(environment['MAIL_PASSWORD_FILE']), '\n');

  expect(() => readConfiguration(environment)).toThrow('MAIL_PASSWORD_FILE');
});
