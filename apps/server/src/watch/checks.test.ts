import { expect, it } from 'vitest';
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

const now = new Date('2027-01-31T12:00:00.000Z');
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 60 * 60_000).toISOString();
const gibibyte = 1024 ** 3;
const well: ServerState = {
  isReady: true,
  requests: null,
  provider: null,
  admission: null,
  isBusUp: true,
  oldestDeletionMs: 0,
  oldestMailMs: 0,
};

const codes = (findings: readonly { code: string }[]) => findings.map(({ code }) => code);

it.each([
  ['two servers that are well', [well, well], []],
  ['no server', [], ['server_down']],
  [
    'two servers that are not ready',
    [
      { ...well, isReady: false },
      { ...well, isReady: false },
    ],
    ['server_down'],
  ],
  ['one of two servers', [well], ['too_few_servers']],
  ['a server that hears nothing of the other', [well, { ...well, isBusUp: false }], ['bus_down']],
  [
    'a deletion due for two days',
    [well, { ...well, oldestDeletionMs: 48 * 3_600_000 }],
    ['deletion_stalled'],
  ],
  ['a mail that waits for one hour', [well, { ...well, oldestMailMs: 3_600_000 }], []],
  [
    'a mail that waits for three hours',
    [well, { ...well, oldestMailMs: 3 * 3_600_000 }],
    ['mail_stalled'],
  ],
])('with %s should report %j', (_case, servers, expected) => {
  expect(codes(checkServers(servers))).toEqual(expected);
});

it.each([
  ['a page and a certificate for a month', true, '2027-02-28T12:00:00Z', []],
  ['a certificate that ends in 13 days', true, '2027-02-13T12:00:00Z', ['certificate_expires']],
  ['nobody who answers', false, null, ['page_unreachable']],
])('with %s should report it', (_case, isReachable, end, expected) => {
  const certificateEndsAt = end === null ? null : new Date(end);

  expect(codes(checkPage({ isReachable, certificateEndsAt }, now))).toEqual(expected);
});

it.each([
  [100, 50, []],
  [100, 14, ['disk_low']],
  [100, 4, ['disk_full']],
  // Large in percent, but too little for a database to go on.
  [10, 1.9, ['disk_full']],
])('with a disk of %d GB and %d GB free should report %j', (total, free, expected) => {
  const other = { name: 'data', freeBytes: 90 * gibibyte, totalBytes: 100 * gibibyte };
  const disk = { name: 'backups', freeBytes: free * gibibyte, totalBytes: total * gibibyte };

  const findings = checkDisks([other, disk]);

  expect(codes(findings)).toEqual(expected);
  expect(findings.every(({ detail }) => detail.startsWith('backups'))).toBe(true);
});

it.each([
  ['everything saved', {}, []],
  ['a backup from this morning', { lastBackupAt: hoursAgo(4) }, ['backup_overdue']],
  ['no backup at all', { lastBackupAt: null }, ['backup_overdue']],
  ['a backup that has failed', { failure: 'backup_failed' }, ['backup_failed']],
  ['deletions nobody saves', { changesSavedAt: hoursAgo(1) }, ['deletions_not_saved']],
])('with %s should report it', (_case, changes, expected) => {
  const status = {
    ...{ lastBackupAt: hoursAgo(2), failure: null, failedAt: null },
    changesSavedAt: now.toISOString(),
  };

  expect(codes(checkBackups({ ...status, ...changes }, now))).toEqual(expected);
});

it('with every update ended should report nothing', () => {
  expect(checkUpdate(false)).toEqual([]);
});

it.each([
  ['many failures', { answered: 100, failed: 10 }, ['many_errors']],
  ['a few failures', { answered: 10, failed: 4 }, []],
  ['failures that are rare', { answered: 10_000, failed: 10 }, []],
])('with %s should decide whether to report them', (_case, counts, expected) => {
  expect(codes(checkRequests(counts))).toEqual(expected);
});

it.each([
  ['only silence', { answered: 0, failed: 1 }, ['provider_silent']],
  ['an answer in between', { answered: 1, failed: 5 }, []],
  ['nobody to ask about', { answered: 0, failed: 0 }, []],
])(
  'VWC-08 AK2: with %s from the sign-in service should decide whether to report it',
  (_case, counts, expected) => {
    expect(codes(checkProvider(counts))).toEqual(expected);
  },
);

it.each([
  ['one server refused', { answered: 5, failed: 1 }, ['provider_refuses']],
  ['no server refused', { answered: 5, failed: 0 }, []],
])('VWC-08 AK2: with %s by the sign-in service should decide', (_case, counts, expected) => {
  expect(codes(checkAdmission(counts))).toEqual(expected);
});
