import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const folder = mkdtempSync(join(root, 'node_modules/.quiet-'));

afterAll(() => {
  rmSync(folder, { recursive: true });
});

/** Runs a test with these lines in it, under the same rules as every other one. */
function runTest(name: string, lines: string): { readonly status: number | null; output: string } {
  writeFileSync(
    join(folder, `${name}.test.ts`),
    `import { expect, it, vi } from 'vitest';\nit('runs', () => {\n${lines}\n  expect(vi).toBeDefined();\n});\n`,
  );
  const config = join(folder, 'vitest.config.ts');
  const settings = { root: folder, setupFiles: [join(root, 'vitest.quiet.ts')] };
  writeFileSync(config, `export default { test: ${JSON.stringify(settings)} };\n`);
  const vitest = join(root, 'node_modules/vitest/vitest.mjs');
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [vitest, 'run', '--config', config, '--root', folder, name],
    { encoding: 'utf8' },
  );
  return { status, output: stdout + stderr };
}

it.each([
  ['warn', "globalThis.console.warn('careful');", 'careful'],
  ['error', "globalThis.console.error('broken');", 'broken'],
  ['deprecation', "process.emitWarning('too old', 'DeprecationWarning');", 'too old'],
])('with an unexpected %s should fail', (name, lines, message) => {
  const { status, output } = runTest(name, lines);

  expect(status).toBe(1);
  expect(output).toContain(message);
});

it('with a warning the test expects should pass', () => {
  const lines = `const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
  console.warn('careful');
  expect(warn).toHaveBeenCalledOnce();`;

  expect(runTest('expected', lines).status).toBe(0);
});
