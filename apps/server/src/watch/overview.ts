import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { describe } from './alarms.ts';
import { gigabytes } from './checks.ts';
import { findingCodes } from './findings.ts';

const overviewSchema = z.object({
  at: z.iso.datetime(),
  findings: z.array(z.object({ code: z.enum(findingCodes), detail: z.string() })),
  serversReady: z.number(),
  isPageReachable: z.boolean(),
  certificateEndsAt: z.iso.datetime().nullable(),
  disks: z.array(z.object({ name: z.string(), freeBytes: z.number(), totalBytes: z.number() })),
  lastBackupAt: z.iso.datetime().nullable(),
  requests: z.object({ all: z.number(), bad: z.number() }),
  sendsAlarms: z.boolean(),
});

export type Overview = z.infer<typeof overviewSchema>;

/** Older than that, it says nothing about now. */
const freshForMs = 5 * 60_000;

const pathIn = (directory: string) => join(directory, 'watch.json');

export async function writeOverview(directory: string, overview: Overview): Promise<void> {
  const path = pathIn(directory);
  await writeFile(`${path}.part`, JSON.stringify(overview));
  await rename(`${path}.part`, path);
}

export async function readOverview(directory: string): Promise<Overview> {
  return overviewSchema.parse(JSON.parse(await readFile(pathIn(directory), 'utf8')));
}

/** A few lines for a person at the server. Tells whether everything is well. */
export function printOverview(
  overview: Overview,
  now: Date,
): { readonly text: string; readonly isWell: boolean } {
  const { at, findings, disks, requests, certificateEndsAt, lastBackupAt } = overview;
  const isFresh = now.getTime() - new Date(at).getTime() < freshForMs;
  const problems = [
    ...(isFresh ? [] : [`Nobody has looked since ${at}. Is the service "watch" running?`]),
    ...findings.map(({ code, detail }) => describe(code, detail)),
  ];
  const rows = [
    ['Servers ready', String(overview.serversReady)],
    ['Page over HTTPS', overview.isPageReachable ? 'yes' : 'no'],
    ['Certificate until', certificateEndsAt ?? 'unknown'],
    ['Last backup', lastBackupAt ?? 'none'],
    ...disks.map(({ name, freeBytes, totalBytes }) => [
      `Disk of ${name}`,
      `${gigabytes(freeBytes)} of ${gigabytes(totalBytes)} free`,
    ]),
    ['Failed requests', `${String(requests.bad)} of ${String(requests.all)} in 15 minutes`],
    ['Alarms are sent', overview.sendsAlarms ? 'yes' : 'no, only shown here'],
  ];
  const lines = [
    problems.length === 0 ? 'Everything is well.' : 'Needs your attention:',
    ...problems.map((problem) => `  - ${problem}`),
    '',
    ...rows.map(([name = '', value = '']) => `${name.padEnd(20)}${value}`),
  ];
  return { text: `${lines.join('\n')}\n`, isWell: problems.length === 0 };
}
