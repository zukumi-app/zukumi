import { expect, it, onTestFinished, vi } from 'vitest';
import { printSheets, rulesFor } from './print-sheets';

const across = { paper: { width: 297, height: 210 } };
const upright = { paper: { width: 210, height: 297 } };

it('SVE-09 AK2: with sheets turned both ways should give each its own size of page', () => {
  const rules = rulesFor([across, upright]);

  expect(rules).toContain('@page { size: 297mm 210mm; margin: 0; }');
  expect(rules).toContain('@page across { size: 297mm 210mm; margin: 0; }');
  expect(rules).toContain('@page upright { size: 210mm 297mm; margin: 0; }');
});

it('SVE-09 AK1: with sheets to print should hide everything else of the page', () => {
  expect(rulesFor([across])).toContain('body > :not(.print-sheets) { display: none !important; }');
});

const sheet = {
  ...{ paper: across.paper, picture: { width: 1, height: 1 } },
  view: { x: 0, y: 0, width: 1, height: 1 },
};
const sheets = [{ sheet, content: new Blob() }];

/** A page whose pictures are ready as soon as the test says so, in the order in which they came. */
function pageWith(...ready: readonly Promise<void>[]) {
  const waiting = [...ready];
  const print = vi.fn();
  const create = vi.spyOn(URL, 'createObjectURL');
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  class Picture {
    src = '';
    readonly style = {};
    decode = (): Promise<void> => waiting.shift() ?? Promise.resolve();
  }
  vi.stubGlobal('document', {
    createElement: () => ({ append: vi.fn(), remove: vi.fn() }),
    body: { append: vi.fn() },
  });
  vi.stubGlobal('Image', Picture);
  vi.stubGlobal('print', print);
  vi.stubGlobal('addEventListener', vi.fn());
  onTestFinished(() => {
    vi.unstubAllGlobals();
    create.mockRestore();
    revoke.mockRestore();
  });
  /** Which of the pictures of this test are gone. What an earlier one has left does not count. */
  const cleared = (): boolean[] =>
    create.mock.results.map(({ value }) =>
      revoke.mock.calls.some(([address]) => address === value),
    );
  return { print, cleared };
}

it.each([
  ['allowed', true, 1],
  ['no longer allowed', false, 0],
])(
  'WRK-13 AK2: with printing %s once the pictures are ready should open the dialog accordingly',
  async (_case, isAllowed, times) => {
    let mayPrint = !isAllowed;
    const { promise, resolve } = Promise.withResolvers<undefined>();
    const { print } = pageWith(promise);
    const printing = Promise.allSettled([printSheets(sheets, () => mayPrint)]);

    mayPrint = isAllowed;
    resolve(undefined);
    await printing;

    expect(print).toHaveBeenCalledTimes(times);
  },
);

it.each<[string, () => Promise<undefined>]>([
  ['fail', async () => Promise.reject(new Error('The address is gone'))],
  ['are ready after all', async () => Promise.resolve(undefined)],
])(
  'SVE-09 AK1: with a second attempt while the pictures of the first one %s should print only the second one',
  async (_case, settle) => {
    const first = Promise.withResolvers<undefined>();
    const second = Promise.withResolvers<undefined>();
    const { print, cleared } = pageWith(first.promise, second.promise);
    const former = Promise.allSettled([printSheets(sheets, () => true)]);
    const latter = printSheets(sheets, () => true);

    first.resolve(settle());
    const [outcome] = await former;
    const printedByThen = print.mock.calls.length;
    const clearedByThen = cleared();
    second.resolve(undefined);
    await latter;

    expect(outcome.status).toBe('rejected');
    expect(printedByThen).toBe(0);
    expect(clearedByThen).toEqual([true, false]);
    expect(cleared()).toEqual([true, false]);
    expect(print).toHaveBeenCalledOnce();
  },
);
