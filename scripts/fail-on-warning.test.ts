import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const watch = `--import=${join(import.meta.dirname, 'fail-on-warning.ts')}`;

function run(lines: string): { readonly status: number | null; readonly output: string } {
  const { status, stderr } = spawnSync(process.execPath, [watch, '--eval', lines], {
    encoding: 'utf8',
    env: {},
  });
  return { status, output: stderr };
}

const tooMany =
  "const { EventEmitter } = require('node:events'); const one = new EventEmitter(); for (let i = 0; i < 11; i += 1) one.on('a', () => {});";

it.each([
  ['a deprecation', "process.emitWarning('too old', 'DeprecationWarning');"],
  ['any warning', "process.emitWarning('careful');"],
  ['too many listeners', tooMany],
  [
    'a tool that ends with success',
    "process.emitWarning('careful'); setTimeout(() => process.exit(0), 50);",
  ],
])('with %s should fail and keep the warning', (_, lines) => {
  const { status, output } = run(lines);

  expect(status).toBe(1);
  expect(output).toContain('Warning: ');
});

it('with a tool that warns and fails should keep its exit code', () => {
  expect(run("process.emitWarning('careful'); process.exitCode = 3;").status).toBe(3);
});

it('with a quiet tool should pass', () => {
  expect(run('').status).toBe(0);
});
