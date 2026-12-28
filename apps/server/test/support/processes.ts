import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { inject } from 'vitest';
import { asApplication } from '../database.ts';
import { freePort } from './free-port.ts';
import { settingsKey } from './server.ts';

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

  private readonly directory: string;

  private constructor(directory: string) {
    this.directory = directory;
  }

  static async create(): Promise<Processes> {
    const directory = await mkdtemp(join(tmpdir(), 'zukumi-process-'));
    await writeFile(join(directory, 'settings-key'), settingsKey.toString('hex'));
    return new Processes(directory);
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
    const keep = (line: string): void => {
      lines.push(line);
    };
    output.on('line', keep);
    createInterface({ input: child.stderr }).on('line', keep);
    const exited = new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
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
      SETTINGS_KEY_FILE: join(this.directory, 'settings-key'),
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
