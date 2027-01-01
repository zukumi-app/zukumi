import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { ConfigurationError } from '../config.ts';

const schema = z.object({
  /** Address people enter in the browser. */
  PUBLIC_ORIGIN: z.url({ protocol: /^https$/ }),
  /** Name of the container that answers on it. */
  WEB_HOST: z.string().min(1),
  SERVER_ORIGIN: z.url({ protocol: /^http$/ }),
  STATUS_DIRECTORY: z.string().min(1),
  /** Any directory on the disk of the volumes, and one on that of the backups. */
  DATA_DIRECTORY: z.string().min(1),
  BACKUP_DIRECTORY: z.string().min(1),
  /** Contains something as long as an update has not ended. */
  UPDATE_DIRECTORY: z.string().min(1),
  ALARM_URL_FILE: z.string().min(1),
  HEARTBEAT_URL_FILE: z.string().min(1),
});

export interface WatchConfiguration {
  readonly page: URL;
  readonly webHost: string;
  readonly servers: URL;
  readonly statusDirectory: string;
  readonly updateDirectory: string;
  readonly directories: { readonly data: string; readonly backups: string };
  /** Takes alarms. `null`: they only appear in the overview. */
  readonly alarms: URL | null;
  /** Hears from here every minute, and raises the alarm itself when it does not. */
  readonly heartbeat: URL | null;
}

export function readWatchConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
): WatchConfiguration {
  const { success, data, error } = schema.safeParse(environment);
  if (!success) throw new ConfigurationError(error.issues.map(({ path }) => path.join('.')));
  return {
    page: new URL(data.PUBLIC_ORIGIN),
    webHost: data.WEB_HOST,
    servers: new URL(data.SERVER_ORIGIN),
    statusDirectory: data.STATUS_DIRECTORY,
    updateDirectory: data.UPDATE_DIRECTORY,
    directories: { data: data.DATA_DIRECTORY, backups: data.BACKUP_DIRECTORY },
    alarms: readAddress(data.ALARM_URL_FILE, 'ALARM_URL_FILE'),
    heartbeat: readAddress(data.HEARTBEAT_URL_FILE, 'HEARTBEAT_URL_FILE'),
  };
}

/** In a file, because such an address is often all that is needed to write to it. */
function readAddress(path: string, key: string): URL | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8').trim();
  } catch {
    throw new ConfigurationError([key]);
  }
  if (text === '') return null;
  if (!URL.canParse(text) || new URL(text).protocol !== 'https:') {
    throw new ConfigurationError([key], 'The file has to contain an address with https');
  }
  return new URL(text);
}
