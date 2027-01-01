import type { BackupStatus } from '../backup/status.ts';
import type { Finding } from './findings.ts';
import type { Counts } from './recent-counts.ts';

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;
const gibibyte = 1024 ** 3;
/** The stack runs two, so that one can fail. */
const serversExpected = 2;
/** Renewal begins a month before the end, so something has been wrong for weeks. */
const certificateDays = 14;

export interface ServerState {
  readonly isReady: boolean;
  /** `null` if the server could not be asked. */
  readonly requests: Counts | null;
  /** Questions to the sign-in service whether people may stay signed in. */
  readonly provider: Counts | null;
  /** The same questions, by whether the service has accepted the server that asks. */
  readonly admission: Counts | null;
  readonly isBusUp: boolean;
  readonly oldestDeletionMs: number;
  readonly oldestMailMs: number;
}

export interface DiskState {
  readonly name: string;
  readonly freeBytes: number;
  readonly totalBytes: number;
}

export interface PageState {
  readonly isReachable: boolean;
  /** `null` if nobody could be asked. */
  readonly certificateEndsAt: Date | null;
}

export function checkServers(servers: readonly ServerState[]): Finding[] {
  const ready = servers.filter(({ isReady }) => isReady);
  const detail = `${String(ready.length)} of ${String(serversExpected)} ready`;
  if (ready.length === 0) return [{ code: 'server_down', detail }];
  const oldestMs = Math.max(...servers.map(({ oldestDeletionMs }) => oldestDeletionMs));
  const oldestMailMs = Math.max(...servers.map((server) => server.oldestMailMs));
  return [
    ...(ready.length < serversExpected ? [{ code: 'too_few_servers', detail } as const] : []),
    ...(ready.every(({ isBusUp }) => isBusUp)
      ? []
      : [{ code: 'bus_down', detail: 'seen by a server' } as const]),
    // The keeper tries every hour, so a day means that it does not succeed or is gone.
    ...(oldestMs > dayMs
      ? [{ code: 'deletion_stalled', detail: `for ${hours(oldestMs)}` } as const]
      : []),
    // Several attempts have failed by then.
    ...(oldestMailMs > 2 * hourMs
      ? [{ code: 'mail_stalled', detail: `for ${hours(oldestMailMs)}` } as const]
      : []),
  ];
}

export function checkPage({ isReachable, certificateEndsAt }: PageState, now: Date): Finding[] {
  const daysLeft =
    certificateEndsAt === null ? null : (certificateEndsAt.getTime() - now.getTime()) / dayMs;
  return [
    ...(isReachable ? [] : [{ code: 'page_unreachable', detail: 'over HTTPS' } as const]),
    ...(daysLeft !== null && daysLeft < certificateDays
      ? [{ code: 'certificate_expires', detail: `${daysLeft.toFixed(0)} days left` } as const]
      : []),
  ];
}

/** Names only the fullest, because several directories can lie on the same disk. */
export function checkDisks(disks: readonly DiskState[]): Finding[] {
  const [fullest] = disks.toSorted((a, b) => shareOf(a) - shareOf(b));
  if (fullest === undefined) return [];
  const { name, freeBytes } = fullest;
  const share = shareOf(fullest);
  const detail = `${name}: ${gigabytes(freeBytes)} free, ${(share * 100).toFixed(0)} %`;
  if (share < 0.05 || freeBytes < 2 * gibibyte) return [{ code: 'disk_full', detail }];
  return share < 0.15 ? [{ code: 'disk_low', detail }] : [];
}

export function checkBackups(status: BackupStatus, now: Date): Finding[] {
  const age = (time: string | null) =>
    time === null ? Infinity : now.getTime() - new Date(time).getTime();
  const { lastBackupAt, failure, changesSavedAt } = status;
  return [
    ...(failure === null ? [] : [{ code: 'backup_failed', detail: failure } as const]),
    // One an hour, and with many new pictures it may take its time.
    ...(age(lastBackupAt) > 3 * hourMs
      ? [{ code: 'backup_overdue', detail: `last: ${lastBackupAt ?? 'none'}` } as const]
      : []),
    ...(age(changesSavedAt) > minuteMs
      ? [{ code: 'deletions_not_saved', detail: `last: ${changesSavedAt ?? 'none'}` } as const]
      : []),
  ];
}

export function checkUpdate(isUpdating: boolean): Finding[] {
  if (!isUpdating) return [];
  return [{ code: 'update_unfinished', detail: 'the status says what to do' }];
}

/** Over the last minutes. A few failures or rare ones are no reason to get up. */
export function checkRequests({ answered, failed }: Counts): Finding[] {
  const all = answered + failed;
  if (failed < 5 || failed / all < 0.02) return [];
  return [{ code: 'many_errors', detail: `${String(failed)} of ${String(all)} in 15 minutes` }];
}

/** Over the last minutes. As long as it answers for anybody, the sign-in service is there. */
export function checkProvider({ answered, failed }: Counts): Finding[] {
  if (failed === 0 || answered > 0) return [];
  return [{ code: 'provider_silent', detail: `${String(failed)} questions without an answer` }];
}

/** Over the last minutes. One of the servers may have an old secret, so others do not make up for it. */
export function checkAdmission({ failed }: Counts): Finding[] {
  if (failed === 0) return [];
  return [{ code: 'provider_refuses', detail: `${String(failed)} questions refused` }];
}

function shareOf({ freeBytes, totalBytes }: DiskState): number {
  return freeBytes / totalBytes;
}

export function gigabytes(bytes: number): string {
  return `${(bytes / gibibyte).toFixed(1)} GB`;
}

function hours(milliseconds: number): string {
  return `${(milliseconds / hourMs).toFixed(0)} hours`;
}
