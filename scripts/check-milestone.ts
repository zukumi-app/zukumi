import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

export interface Step {
  readonly name: string;
  /** Parameters for pnpm. */
  readonly command: readonly string[];
}

export interface Result {
  readonly name: string;
  /** Exit code, or the signal that ended the step. */
  readonly end: number | string;
  readonly seconds: number;
}

export const steps: readonly Step[] = [
  { name: 'check', command: ['check'] },
  { name: 'test:server', command: ['test:server'] },
  { name: 'test:leak', command: ['test:leak'] },
  { name: 'test:e2e', command: ['test:e2e'] },
  { name: 'test:measure', command: ['test:measure'] },
  { name: 'check:coverage', command: ['check:coverage'] },
  { name: 'check:requirements', command: ['check:requirements'] },
  // After everything that keeps the machine busy.
  { name: 'test:pace', command: ['test:pace'] },
  { name: 'audit', command: ['audit', '--audit-level', 'high'] },
];

/** Runs every step, also after a failed one, so that one run shows everything that is missing. */
export function runSteps(
  all: readonly Step[],
  run: (command: readonly string[]) => number | string,
  now: () => number,
): Result[] {
  return all.map(({ name, command }) => {
    const startedAt = now();
    const end = run(command);
    return { name, end, seconds: Math.round((now() - startedAt) / 1000) };
  });
}

export function hasFailed({ end }: Result): boolean {
  return end !== 0;
}

export function describeResults(results: readonly Result[]): string {
  const width = Math.max(...results.map(({ name }) => name.length));
  const lines = results.map((result) => {
    const verdict = hasFailed(result) ? 'FAILED' : 'ok';
    return `  ${result.name.padEnd(width)}  ${verdict.padEnd(6)}  exit ${String(result.end)}  ${String(result.seconds)} s`;
  });
  const failed = results.filter(hasFailed).length;
  const total =
    failed === 0
      ? 'All steps passed'
      : `${String(failed)} of ${String(results.length)} steps failed`;
  return ['Milestone', ...lines, total].join('\n');
}

function runPnpm(command: readonly string[]): number | string {
  process.stdout.write(`\n> pnpm ${command.join(' ')}\n`);
  const { status, signal, error } = spawnSync('pnpm', command, { stdio: 'inherit' });
  if (error !== undefined) throw error;
  return status ?? signal ?? 'unknown';
}

if (import.meta.main) {
  // The browser tests write here what they have run, and the check after them reads it. Every run
  // gets a directory of its own, because counts of another build would be wrong.
  const counts = `../node_modules/.coverage/browser-${String(Date.now())}`;
  process.env['ZUKUMI_COVERAGE'] ??= resolve(import.meta.dirname, counts);
  // Every step inherits it, and so does each tool the step starts.
  const watch = `--import="${resolve(import.meta.dirname, 'fail-on-warning.ts')}"`;
  process.env['NODE_OPTIONS'] = `${process.env['NODE_OPTIONS'] ?? ''} ${watch}`;
  // The step for the server runs its unit tests, so the first one leaves them out.
  process.env['ZUKUMI_SERVER_APART'] = '1';
  const results = runSteps(steps, runPnpm, () => performance.now());
  process.stdout.write(`\n${describeResults(results)}\n`);
  process.stdout.write(
    'Not included: the time per frame. Measure it on a machine without other work, see tests/measure/frames.\n',
  );
  if (results.some(hasFailed)) process.exitCode = 1;
}
