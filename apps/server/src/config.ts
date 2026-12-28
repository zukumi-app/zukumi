import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { applicationRole } from './database/application-role.ts';
import { isLoopback } from './http/origin.ts';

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
  /** How long the audit log keeps its entries. Nobody can change it in the application. */
  AUDIT_MONTHS: z.coerce.number().int().min(1).max(12).default(12),
  /** Keeps the files of older versions of the web app. Without it, their tabs may have to load anew. */
  WEB_FILES_DIRECTORY: z.string().min(1).optional(),
});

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
  /** Holds 64 hexadecimal digits. All instances have to share it, and it is needed to restore a copy. */
  SETTINGS_KEY_FILE: z.string().min(1),
  TEST_TIME_OFFSET_MS: z.coerce.number().int().optional(),
  TEST_STOP_AT: z.string().min(1).optional(),
});

const testKeys = ['TEST_TIME_OFFSET_MS', 'TEST_STOP_AT'] as const;

/** Browser tests run side by side and nearly all of them act as the same person. */
export const requestsPerMinute = { local: 300, test: 3000, production: 300 } as const;

const passwordKeyByRole = {
  [applicationRole]: 'APPLICATION_PASSWORD_FILE',
  zukumi_keeper: 'KEEPER_PASSWORD_FILE',
} as const;

type Environment = Readonly<Record<string, string | undefined>>;

export interface Configuration {
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly busUrl: string;
  /** Place for the pictures. */
  readonly mediaDirectory: string;
  readonly webFilesDirectory?: string;
  /** Address people enter in the browser. */
  readonly publicOrigin: URL;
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
  refuseOpenDemoSignIn(ZUKUMI_ENV, PUBLIC_ORIGIN);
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
    ...webFilesOf(values),
    publicOrigin: PUBLIC_ORIGIN,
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
    ...webFilesOf(values),
  };
}

function webFilesOf({ WEB_FILES_DIRECTORY: webFilesDirectory }: z.output<typeof setupSchema>) {
  return webFilesDirectory === undefined ? {} : { webFilesDirectory };
}

/** Signing in as a demo person needs no password, so nobody from outside may reach the server. */
function refuseOpenDemoSignIn(environment: string, origin: URL): void {
  const reason =
    'The demo sign-in only starts in a local or test environment on a loopback address';
  if (environment === 'production') throw new ConfigurationError(['ZUKUMI_ENV'], reason);
  if (!isLoopback(origin)) throw new ConfigurationError(['PUBLIC_ORIGIN'], reason);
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
