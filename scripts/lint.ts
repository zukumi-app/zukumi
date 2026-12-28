import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const areas = ['packages', 'apps/server', 'apps/web', 'tests'] as const;
const framework = 'apps/web/.nuxt';

/**
 * What each run looks at. Every area gets a process of its own, because one that holds the types of all
 * of them needs more memory than a small machine has. The last run takes whatever no other one has.
 */
export function lintRuns(): string[][] {
  const others = areas.flatMap((area) => ['--ignore-pattern', `${area}/`]);
  return [...areas.map((area) => [area]), ['.', ...others]];
}

function run(command: string, parameters: readonly string[]): boolean {
  const { status, error } = spawnSync(command, parameters, { stdio: 'inherit' });
  if (error !== undefined) throw error;
  return status === 0;
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '..');
  process.chdir(root);
  // Names and types the framework adds are only known after it has written them down.
  const isPrepared =
    existsSync(framework) || run('pnpm', ['--filter', '@zukumi/web', 'exec', 'nuxt', 'prepare']);
  const eslint = 'node_modules/eslint/bin/eslint.js';
  const results = lintRuns().map((what) =>
    run(process.execPath, [eslint, ...what, '--max-warnings', '0', ...process.argv.slice(2)]),
  );
  if (!isPrepared || results.includes(false)) process.exitCode = 1;
}
