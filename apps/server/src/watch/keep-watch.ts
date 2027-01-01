import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import type { LoggerService } from '@nestjs/common';
import { exists } from '../backup/dump-request.ts';
import { StatusFile } from '../backup/status.ts';
import type { Clock } from '../clock.ts';
import { describeError } from '../log.ts';
import { Alarms } from './alarms.ts';
import {
  checkAdmission,
  checkBackups,
  checkDisks,
  checkPage,
  checkProvider,
  checkRequests,
  checkServers,
  checkUpdate,
  type ServerState,
} from './checks.ts';
import type { WatchConfiguration } from './configuration.ts';
import { lookAtDisks, lookAtPage, lookAtServers } from './look.ts';
import { writeOverview } from './overview.ts';
import { RecentCounts, type Counts } from './recent-counts.ts';
import { sendHeartbeat, sendMessage } from './send.ts';

const intervalMs = 60_000;

export interface Watching {
  readonly configuration: WatchConfiguration;
  readonly clock: Clock;
  readonly logger: LoggerService;
}

/** Looks around every minute until the signal comes. */
export async function keepWatch(watching: Watching, signal: AbortSignal): Promise<void> {
  const watch = new Watch(watching);
  while (!signal.aborted) {
    try {
      await watch.look();
    } catch (error) {
      watching.logger.error('looking around failed', describeError(error));
    }
    await pause(intervalMs, undefined, { signal }).catch((error: unknown) => {
      if (!signal.aborted) throw error;
    });
  }
}

function countsOf(
  states: ReadonlyMap<string, ServerState>,
  kind: 'requests' | 'provider' | 'admission',
): Map<string, Counts | null> {
  return new Map([...states].map(([address, state]) => [address, state[kind]]));
}

export class Watch {
  private readonly requests = new RecentCounts();
  private readonly provider = new RecentCounts();
  private readonly admission = new RecentCounts();
  private readonly alarms: Alarms;
  private readonly backups: StatusFile;

  private readonly watching: Watching;

  constructor(watching: Watching) {
    this.watching = watching;
    const { page, statusDirectory } = watching.configuration;
    this.alarms = new Alarms(page.host);
    this.backups = new StatusFile(statusDirectory);
  }

  async look(): Promise<void> {
    const { configuration, clock, logger } = this.watching;
    const { page, webHost, servers, directories, statusDirectory, updateDirectory } = configuration;
    const [states, pageState, disks, backup, isUpdating] = await Promise.all([
      lookAtServers(servers),
      lookAtPage(page, webHost),
      lookAtDisks(directories),
      this.backups.read(),
      exists(join(updateDirectory, 'state')),
    ]);
    const now = clock.now();
    const requests = this.requests.look(countsOf(states, 'requests'), now);
    const findings = [
      ...checkServers([...states.values()]),
      ...checkPage(pageState, now),
      ...checkDisks(disks),
      ...checkBackups(backup, now),
      ...checkUpdate(isUpdating),
      ...checkRequests(requests),
      ...checkProvider(this.provider.look(countsOf(states, 'provider'), now)),
      ...checkAdmission(this.admission.look(countsOf(states, 'admission'), now)),
    ];
    const { message, confirm } = this.alarms.next(findings, now);
    if (message !== null) {
      logger.warn('alarm', { findings: findings.map(({ code }) => code) });
      if (await this.reaches(configuration.alarms, (target) => sendMessage(target, message))) {
        confirm();
      }
    }
    if (findings.length === 0) await this.reaches(configuration.heartbeat, sendHeartbeat);
    // Last, because a full disk keeps it from being written but must not keep the alarm.
    await writeOverview(statusDirectory, {
      at: now.toISOString(),
      findings,
      serversReady: [...states.values()].filter(({ isReady }) => isReady).length,
      isPageReachable: pageState.isReachable,
      certificateEndsAt: pageState.certificateEndsAt?.toISOString() ?? null,
      disks,
      lastBackupAt: backup.lastBackupAt,
      requests: { all: requests.answered + requests.failed, bad: requests.failed },
      sendsAlarms: configuration.alarms !== null,
    });
  }

  /** Without a target there is nothing to wait for. After a failure, the next look tries again. */
  private async reaches(
    target: URL | null,
    send: (target: URL) => Promise<void>,
  ): Promise<boolean> {
    if (target === null) return true;
    try {
      await send(target);
      return true;
    } catch (error) {
      this.watching.logger.error('nobody was told', describeError(error));
      return false;
    }
  }
}
