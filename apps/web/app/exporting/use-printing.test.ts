import type { Drawing, Sheet } from '@zukumi/engine/export';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed, nextTick, shallowRef } from 'vue';
import type { BoardExport } from './board-export';
import type { Look } from './choices';
import { printSheets } from './print-sheets';
import { MOST_SHEETS, usePrinting } from './use-printing';

vi.mock('./print-sheets');

const look: Look = { scale: 1, scheme: 'light', background: true, notePaper: 'flat' };
const printed = vi.mocked(printSheets);
const drawSheet = vi.fn<BoardExport['drawSheet']>();
const reported = vi.fn();

/** Every drawing needs so many sheets once it is spread out. */
function open(count: number) {
  const sheetsOf: BoardExport['sheetsOf'] = (drawings, paper, isSpread) =>
    drawings.flatMap(() =>
      Array.from({ length: isSpread ? count : 1 }, (_, index) => ({ paper, index }) as never),
    );
  const source = shallowRef<BoardExport | null>({ sheetsOf, drawSheet } as unknown as BoardExport);
  const drawings = shallowRef<readonly Drawing[] | null>([{} as Drawing]);
  return { source, drawings, ...usePrinting(source, drawings, { paper: 'a4', isSpread: true }) };
}

beforeEach(() => {
  printed.mockReset().mockResolvedValue();
  drawSheet.mockReset().mockImplementation(() => Promise.resolve(new Blob()));
  reported.mockReset();
  for (const [name, value] of Object.entries({
    computed,
    nextTick,
    shallowRef,
    reportError: reported,
  })) {
    vi.stubGlobal(name, value);
  }
  return () => {
    vi.unstubAllGlobals();
  };
});

it('SVE-09 AK2: with a board on three sheets should hand all of them to the printer in order', async () => {
  const { print, isPreparing } = open(3);

  const hasOpened = await print(look);

  const sheets = printed.mock.lastCall?.[0].map(
    ({ sheet }) => sheet as unknown as { index: number },
  );
  expect(hasOpened).toBe(true);
  expect(sheets?.map(({ index }) => index)).toEqual([0, 1, 2]);
  expect(isPreparing.value).toBe(false);
});

it('SVE-09 AK3: with another paper chosen should lay the sheets out again', () => {
  const { paper, isSpread, sheets } = open(3);
  const before = sheets.value.length;

  paper.value = 'a3';
  isSpread.value = false;

  expect(before).toBe(3);
  expect(sheets.value).toEqual([{ paper: 'a3', index: 0 } as unknown as Sheet]);
});

it.each([
  ['as many sheets as anybody needs', MOST_SHEETS, true],
  ['one sheet more than that', MOST_SHEETS + 1, false],
  ['nothing on them', 0, false],
])('SVE-09 AK2: with %s should offer to print: %i, %s', async (_case, count, isOffered) => {
  const { isPossible, print } = open(count);

  expect(isPossible.value).toBe(isOffered);
  await expect(print(look)).resolves.toBe(isOffered);
  expect(printed).toHaveBeenCalledTimes(isOffered ? 1 : 0);
});

it('SVE-09 AK1: with fonts or drawings still on their way should have nothing to print', async () => {
  const { source, drawings, isPossible, print } = open(1);
  drawings.value = null;
  const withoutDrawings = isPossible.value;
  source.value = null;

  await expect(print(look)).resolves.toBe(false);

  expect([withoutDrawings, isPossible.value]).toEqual([false, false]);
});

it('SVE-09 AK1: with sheets being prepared should not begin a second time', async () => {
  const drawing = Promise.withResolvers<Blob>();
  drawSheet.mockReturnValueOnce(drawing.promise);
  const { print } = open(1);
  const first = print(look);

  await expect(print(look)).resolves.toBe(false);

  drawing.resolve(new Blob());
  await expect(first).resolves.toBe(true);
  expect(printed).toHaveBeenCalledOnce();
});

it('SVE-09 AK1: with a sheet that cannot be drawn should say so and allow another attempt', async () => {
  drawSheet.mockRejectedValueOnce(new Error('too large'));
  const { print, hasFailed, isPossible } = open(1);
  const first = await print(look);
  const after = [hasFailed.value, isPossible.value];

  const second = await print(look);

  expect([first, ...after]).toEqual([false, true, true]);
  expect([second, hasFailed.value]).toEqual([true, false]);
  expect(reported).toHaveBeenCalledOnce();
});
