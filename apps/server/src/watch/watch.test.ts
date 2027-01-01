import { once } from 'node:events';
import type * as Files from 'node:fs/promises';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import { readWatchConfiguration } from './configuration.ts';
import { keepWatch, Watch } from './keep-watch.ts';
import { lookAtServers, readMetrics } from './look.ts';
import { printOverview, readOverview } from './overview.ts';

const now = new Date('2027-01-31T12:00:00.000Z');
const metrics = [
  '# TYPE zukumi_responses_total counter',
  'zukumi_responses_total{outcome="answered"} 120',
  'zukumi_responses_total{outcome="failed"} 3',
  'zukumi_provider_checks_total{result="confirmed"} 7',
  'zukumi_provider_checks_total{result="refused"} 1',
  'zukumi_provider_checks_total{result="unanswered"} 2',
  'zukumi_provider_checks_total{result="misconfigured"} 4',
  'zukumi_bus_up 0',
  'zukumi_oldest_deletion_seconds 90',
  'zukumi_oldest_mail_seconds 60',
].join('\n');
// The disk of the machine that runs the tests must not decide about them.
vi.mock('node:fs/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof Files>()),
  statfs: () => Promise.resolve({ bavail: 50, blocks: 100, bsize: 1024 ** 3 }),
}));

let directory: string;
let server: Server;
let origin: string;
let isReady: boolean;
let environment: Record<string, string>;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'zukumi-watch-'));
  isReady = true;
  server = createServer(({ url }, response) => {
    if (url === '/health/ready') response.statusCode = isReady ? 200 : 503;
    response.end(url === '/health/metrics' ? metrics : undefined);
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('No port assigned');
  origin = `http://127.0.0.1:${String(address.port)}`;
  environment = {
    PUBLIC_ORIGIN: 'https://board.example.org',
    // Nobody listens there, so the page counts as unreachable.
    WEB_HOST: '127.0.0.1',
    SERVER_ORIGIN: origin,
    STATUS_DIRECTORY: directory,
    DATA_DIRECTORY: directory,
    BACKUP_DIRECTORY: directory,
    UPDATE_DIRECTORY: directory,
    ALARM_URL_FILE: join(directory, 'alarm-url'),
    HEARTBEAT_URL_FILE: join(directory, 'heartbeat-url'),
  };
  await writeFile(join(directory, 'alarm-url'), '\n');
  await writeFile(join(directory, 'heartbeat-url'), '');
  return async () => {
    server.close();
    vi.unstubAllGlobals();
    await rm(directory, { recursive: true });
  };
});

it('with the measurements of a server should read those that matter', () => {
  expect(readMetrics(metrics)).toEqual({
    requests: { answered: 120, failed: 3 },
    provider: { answered: 8, failed: 2 },
    admission: { answered: 8, failed: 4 },
    isBusUp: false,
    oldestDeletionMs: 90_000,
    oldestMailMs: 60_000,
  });
});

it.each([true, false])('with a server whose readiness is %s should say so', async (ready) => {
  isReady = ready;

  const servers = await lookAtServers(new URL(origin));

  expect([...servers.values()]).toMatchObject([{ isReady: ready, requests: { answered: 120 } }]);
});

it('with a server that does not answer should count it as not ready', async () => {
  server.close();
  await once(server, 'close');

  const servers = await lookAtServers(new URL(origin));

  expect([...servers.values()]).toMatchObject([{ isReady: false }]);
});

it('with empty files for the addresses should send nothing anywhere', () => {
  expect(readWatchConfiguration(environment)).toMatchObject({ alarms: null, heartbeat: null });
});

it.each(['http://example.org/a', 'secret'])(
  'with the address %s should refuse to start without showing it',
  async (address) => {
    await writeFile(join(directory, 'alarm-url'), address);

    const read = () => readWatchConfiguration(environment);

    expect(read).toThrow('ALARM_URL_FILE');
    expect(read).not.toThrow(address);
  },
);

it('with a setting missing should name it', () => {
  delete environment['WEB_HOST'];

  expect(() => readWatchConfiguration(environment)).toThrow('WEB_HOST');
});

const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };

/** Takes alarms in place of a service outside, everything else goes on to the server of the test. */
async function watchWithAlarms(status: number) {
  await writeFile(join(directory, 'alarm-url'), 'https://alarm.example.org/secret');
  const original = fetch;
  const sent: string[] = [];
  vi.stubGlobal('fetch', (target: URL, options: RequestInit) => {
    if (target.hostname !== 'alarm.example.org') return original(target, options);
    if (typeof options.body !== 'string') throw new Error('Alarms are texts');
    sent.push(options.body);
    return Promise.resolve(new Response(null, { status }));
  });
  const configuration = readWatchConfiguration(environment);
  return { sent, watch: new Watch({ configuration, clock: { now: () => now }, logger }) };
}

it('with a disk that is fine and no backup should show both and raise no alarm yet', async () => {
  const { sent, watch } = await watchWithAlarms(200);

  await watch.look();

  const overview = await readOverview(directory);
  expect(overview).toMatchObject({ serversReady: 1, isPageReachable: false, sendsAlarms: true });
  expect(overview.findings.map(({ code }) => code)).toEqual(
    expect.arrayContaining(['too_few_servers', 'bus_down', 'page_unreachable', 'backup_overdue']),
  );
  expect(sent).toEqual([]);
});

it('with a backup that has failed should send an alarm, again if it was refused', async () => {
  const failed = { lastBackupAt: null, failure: 'backup_failed', failedAt: null };
  await writeFile(
    join(directory, 'backup.json'),
    JSON.stringify({ ...failed, changesSavedAt: null }),
  );
  const { sent, watch } = await watchWithAlarms(500);

  await watch.look();
  await watch.look();

  expect(sent).toHaveLength(2);
  expect(JSON.parse(sent[0] ?? '')).toEqual({
    text: 'Zukumi on board.example.org\nALARM The last backup has failed (backup_failed)',
  });
  expect(JSON.stringify(logger.error.mock.calls)).not.toContain('secret');
});

it('with an update that has not ended should say so', async () => {
  await writeFile(join(directory, 'state'), '');
  const { watch } = await watchWithAlarms(200);

  await watch.look();

  const { findings } = await readOverview(directory);
  expect(findings.map(({ code }) => code)).toContain('update_unfinished');
});

it('with the signal to end should stop', async () => {
  const ending = new AbortController();
  const configuration = readWatchConfiguration(environment);
  const running = keepWatch({ configuration, clock: { now: () => now }, logger }, ending.signal);
  await vi.waitFor(() => readOverview(directory));

  ending.abort();

  await expect(running).resolves.toBeUndefined();
});

const calm = {
  at: now.toISOString(),
  findings: [],
  serversReady: 2,
  isPageReachable: true,
  certificateEndsAt: null,
  disks: [{ name: 'data', freeBytes: 1024 ** 3, totalBytes: 2 * 1024 ** 3 }],
  lastBackupAt: null,
  requests: { all: 10, bad: 0 },
  sendsAlarms: false,
};

it('with everything well should say so first', () => {
  const { text, isWell } = printOverview(calm, now);

  expect(isWell).toBe(true);
  expect(text).toMatch(/^Everything is well\./);
  expect(text).toContain('1.0 GB of 2.0 GB free');
});

it('with an old overview should not call it well', () => {
  const { text, isWell } = printOverview(calm, new Date(now.getTime() + 6 * 60_000));

  expect(isWell).toBe(false);
  expect(text).toContain('Nobody has looked since');
});

it('with a finding should name it', () => {
  const findings = [{ code: 'disk_low', detail: 'data' } as const];

  expect(printOverview({ ...calm, findings }, now).text).toContain(
    '  - Little space is left on a disk (data)',
  );
});
