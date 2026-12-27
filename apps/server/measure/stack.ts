import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TestProject } from 'vitest/node';
import { freePort } from '../test/support/free-port.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    measuredDatabase: string;
    /** One address per instance. */
    instances: string[];
  }
}

const file = fileURLToPath(new URL('compose.yml', import.meta.url));
const build = fileURLToPath(new URL('../dist/', import.meta.url));

export default async function setup(project: TestProject): Promise<() => void> {
  const ports = [String(await freePort()), String(await freePort())] as const;
  // Somebody may build again while the measurement runs.
  const copy = mkdtempSync(join(tmpdir(), 'zukumi-measure-'));
  cpSync(build, copy, { recursive: true });
  const compose = (...parameters: string[]): string =>
    execFileSync('docker', ['compose', '--file', file, ...parameters], {
      encoding: 'utf8',
      env: {
        ...process.env,
        ...{ SERVER_BUILD: copy, FIRST_PORT: ports[0], SECOND_PORT: ports[1] },
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    }).trim();
  const cleanUp = (): void => {
    compose('down', '--volumes');
    rmSync(copy, { recursive: true });
  };

  try {
    compose('up', '--wait', '--pull', 'never');
  } catch (error) {
    cleanUp();
    throw error;
  }
  project.provide(
    'measuredDatabase',
    `postgres://measure@${compose('port', 'postgres', '5432')}/measure`,
  );
  project.provide(
    'instances',
    ports.map((port) => `http://127.0.0.1:${port}`),
  );
  return cleanUp;
}
