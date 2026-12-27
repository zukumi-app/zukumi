import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { inject } from 'vitest';
import { asApplication } from '../database.ts';
import { freePort } from './free-port.ts';

export interface RunningCommand {
  readonly child: ChildProcess;
  /** Everything the process has written so far. */
  readonly lines: readonly string[];
  readonly exited: Promise<number | null>;
  readonly listening: Promise<void>;
}

export interface ServerProcess extends RunningCommand {
  readonly url: string;
}

/** Runs built commands as real processes. */
export class Processes {
  private readonly children: ChildProcess[] = [];

  private constructor(private readonly directory: string) {}

  static async create(): Promise<Processes> {
    return new Processes(await mkdtemp(join(tmpdir(), 'zukumi-process-')));
  }

  /** Gives the command nothing but the environment named here. */
  run(
    command: 'main' | 'migrate' | 'keeper',
    environment: Readonly<Record<string, string>>,
  ): RunningCommand {
    const script = fileURLToPath(new URL(`../../dist/${command}.js`, import.meta.url));
    const child = spawn(process.execPath, [script], { cwd: this.directory, env: environment });
    this.children.push(child);
    const lines: string[] = [];
    const output = createInterface({ input: child.stdout });
    output.on('line', (line) => lines.push(line));
    createInterface({ input: child.stderr }).on('line', (line) => lines.push(line));
    const exited = once(child, 'close').then(([code]) => code as number | null);
    const listening = new Promise<void>((resolve) => {
      output.on('line', (line) => {
        if (line.includes('"message":"listening"')) resolve();
      });
    });
    return { child, lines, exited, listening };
  }

  /** Starts a server on a free port and waits until it listens. */
  async startServer(
    databaseUrl: string,
    environment: Readonly<Record<string, string>> = {},
  ): Promise<ServerProcess> {
    const port = String(await freePort());
    const server = this.run('main', {
      ZUKUMI_ENV: 'test',
      DATABASE_URL: asApplication(databaseUrl),
      VALKEY_URL: inject('busUrl'),
      PUBLIC_ORIGIN: `http://127.0.0.1:${port}`,
      PORT: port,
      MEDIA_DIRECTORY: this.directory,
      ...environment,
    });
    const code = await Promise.race([server.listening, server.exited]);
    if (code !== undefined) throw new Error(`The server ended: ${server.lines.join('\n')}`);
    return { ...server, url: `http://127.0.0.1:${port}` };
  }

  async cleanUp(): Promise<void> {
    for (const child of this.children) child.kill('SIGKILL');
    await rm(this.directory, { recursive: true });
  }
}
