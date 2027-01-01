import { format } from 'node:util';
import { afterAll, afterEach, expect } from 'vitest';

/** What nobody has asked for. A test that causes a warning on purpose replaces the method itself. */
const unexpected: string[] = [];

for (const method of ['warn', 'error'] as const) {
  Object.defineProperty(globalThis.console, method, {
    configurable: true,
    writable: true,
    value: (...values: readonly unknown[]) => {
      unexpected.push(format(...values));
    },
  });
}

process.on('warning', ({ name, message }) => {
  unexpected.push(`${name}: ${message}`);
});

function expectQuiet(): void {
  expect(unexpected.splice(0), 'Nothing may warn unless the test expects it').toEqual([]);
}

afterEach(expectQuiet);

afterAll(async () => {
  // The runtime hands on its own warnings one turn later.
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  expectQuiet();
});
