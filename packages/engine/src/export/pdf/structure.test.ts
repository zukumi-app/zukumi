import { expect, it } from 'vitest';
import { PdfFile } from './pdf-file.ts';
import { addStructure } from './structure.ts';

/** How often the parts of a page with so many items are looked at. */
function readsFor(count: number): number {
  let reads = 0;
  const items = Array.from({ length: count }, (_, part) => ({
    role: 'P' as const,
    alternative: null,
    parts: new Proxy([part], {
      get(target, name, receiver): unknown {
        reads += 1;
        return Reflect.get(target, name, receiver);
      },
    }),
  }));
  const file = new PdfFile();
  addStructure(file, [{ page: file.reserve(), title: null, items }]);
  return reads;
}

it('Q-05: with twice as many items should look at their parts only twice as often', () => {
  expect(readsFor(400)).toBe(2 * readsFor(200));
});
