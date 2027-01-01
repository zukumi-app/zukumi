import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { warningsIn } from './quiet-build.ts';

const script = join(import.meta.dirname, 'quiet-build.ts');

function build(lines: string): { readonly status: number | null; readonly output: string } {
  const command = [script, process.execPath, '--eval', lines];
  const { status, stdout, stderr } = spawnSync(process.execPath, command, { encoding: 'utf8' });
  return { status, output: stdout + stderr };
}

it.each([
  ' WARN  [INEFFECTIVE_DYNAMIC_IMPORT] index.ts is also imported statically',
  '[warn] An option is deprecated',
  '\x1B[33mWarning: Invalid input options\x1B[0m',
  '(node:1) [DEP0040] DeprecationWarning: The module is deprecated',
])('with the line "%s" should find it', (line) => {
  expect(warningsIn(`Building\n${line}\nDone`)).toHaveLength(1);
});

it.each(['dist/warning-BjKINu.js', 'dist/warning.js.map', 'Built in 5 s'])(
  'with the line "%s" should find nothing',
  (line) => {
    expect(warningsIn(line)).toEqual([]);
  },
);

it('with a build that warns should fail and show its output', () => {
  const { status, output } = build("console.log('built'); console.error('WARN careful');");

  expect(status).toBe(1);
  expect(output).toContain('built');
  expect(output).toContain('WARN careful');
});

it('with a build that fails should fail as well', () => {
  expect(build('process.exit(3);').status).toBe(1);
});

it('with a quiet build should pass', () => {
  expect(build("console.log('built');").status).toBe(0);
});
