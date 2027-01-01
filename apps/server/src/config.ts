import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { z } from 'zod';
import { applicationRole } from './database/application-role.ts';
import { isLoopback } from './http/origin.ts';
import { usualClaims, type ClaimNames } from './identity/claim-names.ts';
import { isMailAddress } from './mail/message.ts';
import type { MailServer } from './mail/smtp-client.ts';

const databaseSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  DATABASE_PASSWORD_FILE: z.string().min(1).optional(),
});

const setupSchema = databaseSchema.extend({
  /** Without a value the strictest environment applies, so that a forgotten one opens nothing. */
  ZUKUMI_ENV: z.enum(['local', 'test', 'production']).default('production'),
  /** For the role of the running server. Without it, the role keeps the password it has. */
  APPLICATION_PASSWORD_FILE: z.string().min(1).optional(),
  /** The same for the role that deletes what is due. */
  KEEPER_PASSWORD_FILE: z.string().min(1).optional(),
  /** And for the role that reads everything for a backup. */
  BACKUP_PASSWORD_FILE: z.string().min(1).optional(),
  /** How long the audit log keeps its entries. Nobody can change it in the application. */
  AUDIT_MONTHS: z.coerce.number().int().min(1).max(12).default(12),
  /** Becomes the first owner by signing in, with an address the provider has verified. */
  FIRST_OWNER_EMAIL: z.email().optional(),
  /** Keeps the files of older versions of the web app. Without it, their tabs may have to load anew. */
  WEB_FILES_DIRECTORY: z.string().min(1).optional(),
});

const hostSchema = z.hostname();

const serverSchema = setupSchema.extend({
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  PUBLIC_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .refine((origin) => new URL(origin).origin === origin)
    .transform((origin) => new URL(origin)),
  VALKEY_URL: z.url({ protocol: /^rediss?$/ }),
  VALKEY_PASSWORD_FILE: z.string().min(1).optional(),
  /** All instances have to share it. */
  MEDIA_DIRECTORY: z.string().min(1),
  /** Leads to the container that encodes pictures. Without it, the server does so by itself. */
  PICTURE_SOCKET: z.string().min(1).optional(),
  /** Holds 64 hexadecimal digits. All instances have to share it, and it is needed to restore a copy. */
  SETTINGS_KEY_FILE: z.string().min(1),
  /** Address of the provider for OpenID Connect. With it, nobody can pick a demo person any more. */
  OIDC_ISSUER: z
    .url({ protocol: /^https$/ })
    .transform((issuer) => new URL(issuer))
    .optional(),
  OIDC_CLIENT_ID: z.string().min(1).optional(),
  OIDC_CLIENT_SECRET_FILE: z.string().min(1).optional(),
  /** Only people the provider names in this group may sign in, besides owners and allowed domains. */
  OIDC_GROUP: z.string().min(1).optional(),
  /** People the provider names in this group administer, and nobody else besides owners. */
  OIDC_ADMIN_GROUP: z.string().min(1).optional(),
  /** Claims that hold what the server has to know, for providers that name them in their own way. */
  OIDC_GROUP_CLAIM: z.string().min(1).optional(),
  OIDC_NAME_CLAIM: z.string().min(1).optional(),
  OIDC_EMAIL_CLAIM: z.string().min(1).optional(),
  /** Says whether the provider has verified the address. */
  OIDC_EMAIL_VERIFIED_CLAIM: z.string().min(1).optional(),
  /** Asked for besides the usual ones, separated by spaces. */
  OIDC_SCOPES: z.string().transform(wordsOf).optional(),
  /** Without a value, people have the pictures the provider gives for them. */
  OIDC_PICTURE: z.enum(['off']).optional(),
  /** Gives the picture of whoever asks with their access token. */
  OIDC_PICTURE_URL: z
    .url({ protocol: /^https$/ })
    .transform((url) => new URL(url))
    .refine(({ username, password }) => username === '' && password === '')
    .optional(),
  /** The claim that holds the address of the picture. */
  OIDC_PICTURE_CLAIM: z.string().min(1).optional(),
  /** Hosts such an address may lead to, separated by commas. Without a value the one of the provider. */
  OIDC_PICTURE_HOSTS: z.string().transform(hostsOf).pipe(z.array(hostSchema).min(1)).optional(),
  /** Mail server with the name to sign in, without the password. Without it, nothing is sent. */
  MAIL_URL: z
    .url({ protocol: /^smtps?$/ })
    .transform((url) => new URL(url))
    .optional(),
  MAIL_PASSWORD_FILE: z.string().min(1).optional(),
  /** Address of the sender. */
  MAIL_FROM: z.string().refine(isMailAddress).optional(),
  TEST_TIME_OFFSET_MS: z.coerce.number().int().optional(),
  TEST_STOP_AT: z.string().min(1).optional(),
});

/** Mean nothing without the address of the provider. */
const oidcDetails = [
  'OIDC_CLIENT_ID',
  'OIDC_CLIENT_SECRET_FILE',
  'OIDC_GROUP',
  'OIDC_ADMIN_GROUP',
  'OIDC_GROUP_CLAIM',
  'OIDC_NAME_CLAIM',
  'OIDC_EMAIL_CLAIM',
  'OIDC_EMAIL_VERIFIED_CLAIM',
  'OIDC_SCOPES',
  'OIDC_PICTURE',
  'OIDC_PICTURE_URL',
  'OIDC_PICTURE_CLAIM',
  'OIDC_PICTURE_HOSTS',
] as const;

const pictureDetails = ['OIDC_PICTURE_URL', 'OIDC_PICTURE_CLAIM', 'OIDC_PICTURE_HOSTS'] as const;
const claimDetails = ['OIDC_PICTURE_CLAIM', 'OIDC_PICTURE_HOSTS'] as const;

const mailKeys = ['MAIL_URL', 'MAIL_PASSWORD_FILE', 'MAIL_FROM'] as const;

const testKeys = ['TEST_TIME_OFFSET_MS', 'TEST_STOP_AT'] as const;

/** Browser tests run side by side and nearly all of them act as the same person. */
export const requestsPerMinute = { local: 300, test: 3000, production: 300 } as const;

const passwordKeyByRole = {
  [applicationRole]: 'APPLICATION_PASSWORD_FILE',
  zukumi_keeper: 'KEEPER_PASSWORD_FILE',
  zukumi_backup: 'BACKUP_PASSWORD_FILE',
} as const;

type Environment = Readonly<Record<string, string | undefined>>;

/** Where the pictures of people come from. */
export type PictureConfiguration =
  | { readonly from: 'address'; readonly url: URL }
  | { readonly from: 'claim'; readonly claim: string; readonly hosts: readonly string[] };

/** How the server introduces itself to the provider. */
export interface OidcConfiguration {
  readonly issuer: URL;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly admittedGroup: string | null;
  readonly adminGroup: string | null;
  readonly claims: ClaimNames;
  /** Besides the usual ones. */
  readonly scopes: readonly string[];
  /** `null` if the operator wants none. */
  readonly picture: PictureConfiguration | null;
}

export interface MailConfiguration {
  readonly server: MailServer;
  readonly from: string;
}

export interface Configuration {
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly busUrl: string;
  /** Place for the pictures. */
  readonly mediaDirectory: string;
  readonly pictureSocket?: string;
  readonly webFilesDirectory?: string;
  /** Address people enter in the browser. */
  readonly publicOrigin: URL;
  /** Missing if people pick a demo person. */
  readonly oidc?: OidcConfiguration;
  /** Missing if the server sends no mail. */
  readonly mail?: MailConfiguration;
  /** Most requests of one person to one instance. */
  readonly requestsPerMinute: number;
  /** Encrypts settings that can hint at somebody's health. */
  readonly settingsKey: Buffer;
  /** Shifts the clock of the server in tests. */
  readonly timeOffsetMs: number;
  /** Place at which a test ends the process. */
  readonly stopAt: string | null;
}

export interface SetupConfiguration {
  /** Address of the owner of the tables. */
  readonly databaseUrl: string;
  /** Name and password of each role that gets a new one. */
  readonly rolePasswords: readonly (readonly [role: string, password: string])[];
  readonly hasDemoContent: boolean;
  /** Links that everybody knows. */
  readonly hasDemoLinks: boolean;
  /** Further boards to look around in. Tests count on the first ones alone. */
  readonly hasDemoAreas: boolean;
  /** The same people in further organizations, so that tests side by side do not meet. */
  readonly hasTestPeople: boolean;
  readonly auditMonths: number;
  readonly firstOwnerEmail?: string;
  readonly webFilesDirectory?: string;
}

/** Names the affected keys and what is allowed, never the given value. It may be secret. */
export class ConfigurationError extends Error {
  override readonly name = 'ConfigurationError';

  readonly keys: readonly string[];
  readonly reason: string;

  constructor(keys: readonly string[], reason = 'Invalid configuration') {
    super(`${reason}: ${keys.join(', ')}`);
    this.keys = keys;
    this.reason = reason;
  }
}

export function readConfiguration(environment: Environment): Configuration {
  const values = parse(serverSchema, environment);
  const { ZUKUMI_ENV, PUBLIC_ORIGIN } = values;
  const oidc = oidcOf(values);
  if (oidc === null) refuseOpenDemoSignIn(ZUKUMI_ENV, PUBLIC_ORIGIN);
  else refuseOpenTrial(ZUKUMI_ENV, PUBLIC_ORIGIN);
  const mail = mailOf(values);
  const given = testKeys.filter((key) => values[key] !== undefined);
  if (given.length > 0 && ZUKUMI_ENV !== 'test') {
    throw new ConfigurationError(given, 'Only allowed in tests');
  }
  return {
    host: values.HOST,
    port: values.PORT,
    databaseUrl: databaseUrlOf(values),
    busUrl: withPassword(values.VALKEY_URL, values.VALKEY_PASSWORD_FILE, 'VALKEY_PASSWORD_FILE'),
    mediaDirectory: values.MEDIA_DIRECTORY,
    ...(values.PICTURE_SOCKET !== undefined && { pictureSocket: values.PICTURE_SOCKET }),
    ...webFilesOf(values),
    publicOrigin: PUBLIC_ORIGIN,
    ...(oidc !== null && { oidc }),
    ...(mail !== null && { mail }),
    requestsPerMinute: requestsPerMinute[ZUKUMI_ENV],
    settingsKey: settingsKeyOf(values),
    timeOffsetMs: values.TEST_TIME_OFFSET_MS ?? 0,
    stopAt: values.TEST_STOP_AT ?? null,
  };
}

export function readSetupConfiguration(environment: Environment): SetupConfiguration {
  const values = parse(setupSchema, environment);
  return {
    databaseUrl: databaseUrlOf(values),
    rolePasswords: Object.entries(passwordKeyByRole).flatMap(([role, key]) => {
      const path = values[key];
      return path === undefined ? [] : [[role, readSecret(path, key)] as const];
    }),
    hasDemoContent: values.ZUKUMI_ENV !== 'production',
    hasDemoLinks: values.ZUKUMI_ENV === 'local',
    hasDemoAreas: values.ZUKUMI_ENV === 'local',
    hasTestPeople: values.ZUKUMI_ENV === 'test',
    auditMonths: values.AUDIT_MONTHS,
    ...(values.FIRST_OWNER_EMAIL !== undefined && { firstOwnerEmail: values.FIRST_OWNER_EMAIL }),
    ...webFilesOf(values),
  };
}

function webFilesOf({ WEB_FILES_DIRECTORY: webFilesDirectory }: z.output<typeof setupSchema>) {
  return webFilesDirectory === undefined ? {} : { webFilesDirectory };
}

/** `null` without a provider. Half of the settings would be a mistake, so the start fails then. */
function oidcOf(values: z.output<typeof serverSchema>): OidcConfiguration | null {
  const { OIDC_ISSUER: issuer, OIDC_CLIENT_ID: clientId, PUBLIC_ORIGIN: origin } = values;
  const { OIDC_CLIENT_SECRET_FILE: secretFile } = values;
  const { OIDC_GROUP: admittedGroup = null, OIDC_ADMIN_GROUP: adminGroup = null } = values;
  if (issuer === undefined) {
    if (oidcDetails.some((key) => values[key] !== undefined)) {
      throw new ConfigurationError(['OIDC_ISSUER'], 'Needed for the others');
    }
    return null;
  }
  if (clientId === undefined) throw new ConfigurationError(['OIDC_CLIENT_ID']);
  if (secretFile === undefined) throw new ConfigurationError(['OIDC_CLIENT_SECRET_FILE']);
  if (origin.protocol !== 'https:' && !isLoopback(origin)) {
    throw new ConfigurationError(
      ['PUBLIC_ORIGIN'],
      'Only HTTPS is allowed outside of the own machine',
    );
  }
  const clientSecret = readSecret(secretFile, 'OIDC_CLIENT_SECRET_FILE');
  const { OIDC_SCOPES: scopes = [] } = values;
  const claims = claimNamesOf(values);
  const picture = pictureOf(values, issuer);
  return { issuer, clientId, clientSecret, admittedGroup, adminGroup, claims, scopes, picture };
}

/** `null` without a mail server. Half of the settings would be a mistake, so the start fails then. */
function mailOf(values: z.output<typeof serverSchema>): MailConfiguration | null {
  const { MAIL_URL: url, MAIL_PASSWORD_FILE: passwordFile, MAIL_FROM: from } = values;
  if (url === undefined || passwordFile === undefined || from === undefined) {
    const missing = mailKeys.filter((key) => values[key] === undefined);
    if (missing.length === mailKeys.length) return null;
    throw new ConfigurationError(missing, 'Needed for sending mail');
  }
  const password = readSecret(passwordFile, 'MAIL_PASSWORD_FILE');
  if (password === '') throw new ConfigurationError(['MAIL_PASSWORD_FILE']);
  return { server: { ...mailServerOf(url), password }, from };
}

function mailServerOf(url: URL): Omit<MailServer, 'password'> {
  if (url.password !== '') {
    throw new ConfigurationError(['MAIL_URL'], 'The password belongs in MAIL_PASSWORD_FILE');
  }
  const isSecureAtOnce = url.protocol === 'smtps:';
  const port = isSecureAtOnce ? 465 : 587;
  if (url.port !== '' && Number(url.port) !== port) {
    throw new ConfigurationError(['MAIL_URL'], 'Only smtps on 465 and smtp on 587 are allowed');
  }
  const user = decoded(url.username);
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  if (user === '' || !isMailHost(host) || hasMoreThanHost(url)) {
    throw new ConfigurationError(['MAIL_URL']);
  }
  return { host, port, isSecureAtOnce, user };
}

function isMailHost(host: string): boolean {
  return isIP(host) !== 0 || hostSchema.safeParse(host).success;
}

function hasMoreThanHost({ pathname, search, hash }: URL): boolean {
  return !['', '/'].includes(pathname) || search !== '' || hash !== '';
}

/** Empty if it cannot be read. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return '';
  }
}

/** The usual claim about verification speaks of the usual address only, never of another one. */
function claimNamesOf(values: z.output<typeof serverSchema>): ClaimNames {
  const { OIDC_EMAIL_CLAIM: email, OIDC_EMAIL_VERIFIED_CLAIM: emailVerified } = values;
  if (email !== undefined && emailVerified === undefined) {
    throw new ConfigurationError(['OIDC_EMAIL_VERIFIED_CLAIM'], 'Needed for OIDC_EMAIL_CLAIM');
  }
  return {
    groups: values.OIDC_GROUP_CLAIM ?? usualClaims.groups,
    name: values.OIDC_NAME_CLAIM ?? usualClaims.name,
    email: email ?? usualClaims.email,
    emailVerified: emailVerified ?? usualClaims.emailVerified,
  };
}

function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter((word) => word !== '');
}

/** Settings that contradict each other would be a mistake, so the start fails then. */
function pictureOf(
  values: z.output<typeof serverSchema>,
  issuer: URL,
): PictureConfiguration | null {
  const { OIDC_PICTURE: choice, OIDC_PICTURE_URL: url } = values;
  if (choice === 'off') {
    refuseBeside('OIDC_PICTURE', pictureDetails, values);
    return null;
  }
  if (url !== undefined) {
    refuseBeside('OIDC_PICTURE_URL', claimDetails, values);
    return { from: 'address', url };
  }
  const { OIDC_PICTURE_CLAIM: claim = 'picture', OIDC_PICTURE_HOSTS: hosts = [issuer.host] } =
    values;
  return { from: 'claim', claim, hosts };
}

function refuseBeside(
  key: string,
  others: readonly (typeof pictureDetails)[number][],
  values: z.output<typeof serverSchema>,
): void {
  const given = others.filter((other) => values[other] !== undefined);
  if (given.length > 0) throw new ConfigurationError([key, ...given], 'Not allowed together');
}

function hostsOf(text: string): string[] {
  return text.split(',').map((host) => host.trim().toLowerCase());
}

/** Signing in as a demo person needs no password, so nobody from outside may reach the server. */
function refuseOpenDemoSignIn(environment: string, origin: URL): void {
  const reason =
    'The demo sign-in only starts in a local or test environment on a loopback address';
  if (environment === 'production') throw new ConfigurationError(['ZUKUMI_ENV'], reason);
  if (!isLoopback(origin)) throw new ConfigurationError(['PUBLIC_ORIGIN'], reason);
}

/** Any other environment brings demo content, links everybody knows and a clock that can be moved. */
function refuseOpenTrial(environment: string, origin: URL): void {
  if (environment === 'production' || isLoopback(origin)) return;
  throw new ConfigurationError(
    ['ZUKUMI_ENV'],
    'Only production is allowed outside of the own machine',
  );
}

function parse<T extends z.ZodType>(schema: T, environment: Environment): z.output<T> {
  const result = schema.safeParse(environment);
  if (result.success) return result.data;
  throw new ConfigurationError([...new Set(result.error.issues.map(describeIssue))]);
}

function describeIssue(issue: z.core.$ZodIssue): string {
  const key = issue.path.join('.');
  return issue.code === 'invalid_value' ? `${key} (${issue.values.join(', ')})` : key;
}

function databaseUrlOf(values: z.output<typeof databaseSchema>): string {
  return withPassword(values.DATABASE_URL, values.DATABASE_PASSWORD_FILE, 'DATABASE_PASSWORD_FILE');
}

function withPassword(address: string, passwordFile: string | undefined, key: string): string {
  if (passwordFile === undefined) return address;
  const url = new URL(address);
  url.password = readSecret(passwordFile, key);
  return url.href;
}

function settingsKeyOf({ SETTINGS_KEY_FILE: path }: z.output<typeof serverSchema>): Buffer {
  const key = readSecret(path, 'SETTINGS_KEY_FILE');
  if (!/^[\da-f]{64}$/i.test(key)) throw new ConfigurationError(['SETTINGS_KEY_FILE']);
  return Buffer.from(key, 'hex');
}

function readSecret(path: string, key: string): string {
  try {
    return readFileSync(path, 'utf8').trim();
  } catch {
    throw new ConfigurationError([key]);
  }
}
