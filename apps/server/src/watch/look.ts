import { lookup } from 'node:dns/promises';
import { statfs } from 'node:fs/promises';
import { request } from 'node:https';
import { TLSSocket } from 'node:tls';
import type { DiskState, PageState, ServerState } from './checks.ts';

const timeLimitMs = 10_000;

const nobody: ServerState = {
  isReady: false,
  requests: null,
  provider: null,
  admission: null,
  isBusUp: true,
  oldestDeletionMs: 0,
  oldestMailMs: 0,
};

/** Every server behind the name, by address. Those that have ended have no address any more. */
export async function lookAtServers(origin: URL): Promise<Map<string, ServerState>> {
  const addresses = await lookup(origin.hostname, { all: true, family: 4 }).catch(() => []);
  const states = await Promise.all(
    addresses.map(async ({ address }) => {
      const server = new URL(origin);
      server.hostname = address;
      return [address, await lookAtServer(server)] as const;
    }),
  );
  return new Map(states);
}

async function lookAtServer(server: URL): Promise<ServerState> {
  try {
    const [ready, metrics] = await Promise.all(
      ['/health/ready', '/health/metrics'].map((path) =>
        fetch(new URL(path, server), { signal: AbortSignal.timeout(timeLimitMs) }),
      ),
    );
    return { ...readMetrics((await metrics?.text()) ?? ''), isReady: ready?.ok === true };
  } catch {
    return nobody;
  }
}

export function readMetrics(text: string): Omit<ServerState, 'isReady'> {
  const values = new Map(
    text
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('#'))
      .map((line) => {
        const end = line.lastIndexOf(' ');
        return [line.slice(0, end), Number(line.slice(end + 1))];
      }),
  );
  const read = (name: string): number => values.get(name) ?? 0;
  const checks = (result: string): number =>
    read(`zukumi_provider_checks_total{result="${result}"}`);
  const answered = checks('confirmed') + checks('refused');
  return {
    requests: {
      answered: read('zukumi_responses_total{outcome="answered"}'),
      failed: read('zukumi_responses_total{outcome="failed"}'),
    },
    provider: { answered, failed: checks('unanswered') },
    admission: { answered, failed: checks('misconfigured') },
    isBusUp: values.get('zukumi_bus_up') !== 0,
    oldestDeletionMs: read('zukumi_oldest_deletion_seconds') * 1000,
    oldestMailMs: read('zukumi_oldest_mail_seconds') * 1000,
  };
}

/** Opens the page the way a browser does, but from inside, so that the way back in does not matter. */
export async function lookAtPage(page: URL, host: string): Promise<PageState> {
  return new Promise((resolve) => {
    let certificateEndsAt: Date | null = null;
    const asking = request(
      {
        host,
        port: 443,
        path: '/',
        servername: page.hostname,
        headers: { host: page.host, accept: 'text/html' },
        signal: AbortSignal.timeout(timeLimitMs),
        agent: false,
      },
      (response) => {
        response.resume();
        resolve({ isReachable: response.statusCode === 200, certificateEndsAt });
      },
    );
    asking.on('socket', (socket) => {
      socket.on('secureConnect', () => {
        if (socket instanceof TLSSocket) {
          certificateEndsAt = new Date(socket.getPeerCertificate().valid_to);
        }
      });
    });
    asking.on('error', () => {
      resolve({ isReachable: false, certificateEndsAt });
    });
    asking.end();
  });
}

export async function lookAtDisks(
  directories: Readonly<Record<string, string>>,
): Promise<DiskState[]> {
  return Promise.all(
    Object.entries(directories).map(async ([name, directory]) => {
      const { bavail, blocks, bsize } = await statfs(directory);
      return { name, freeBytes: bavail * bsize, totalBytes: blocks * bsize };
    }),
  );
}
