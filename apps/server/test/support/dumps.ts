import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const stack = fileURLToPath(new URL('../compose.yml', import.meta.url));

/** Runs a tool of the database in its container, as the scripts for a server do. */
function run(tool: string, parameters: readonly string[], input?: Buffer): Buffer {
  return execFileSync(
    'docker',
    ['compose', '--file', stack, 'exec', '-T', 'postgres', tool, ...parameters],
    { maxBuffer: 256 * 1024 * 1024, ...(input !== undefined && { input }) },
  );
}

const nameOf = (databaseUrl: string) => new URL(databaseUrl).pathname.slice(1);

/** With the role for backups, which must be able to read everything. */
export function dump(databaseUrl: string): Buffer {
  return run('pg_dump', [
    '--username=zukumi_backup',
    '--format=custom',
    `--dbname=${nameOf(databaseUrl)}`,
  ]);
}

export function load(databaseUrl: string, dumped: Buffer): void {
  const parameters = ['--username=test', '--exit-on-error', `--dbname=${nameOf(databaseUrl)}`];
  run('pg_restore', parameters, dumped);
}
