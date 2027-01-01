import type { Drawing, Sheet, Paper } from '@zukumi/engine/export';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed, nextTick, shallowRef } from 'vue';
import type { BoardExport } from './board-export';
import type { Look } from './choices';
import { printSheets } from './print-sheets';
import { MOST_SHEETS, usePrinting } from './use-printing';

vi.mock('./print-sheets');

const look: Look = { scale: 1, scheme: 'light', background: true, notePaper: 'flat' };
const printed = vi.mocked(printSheets);
const drawSheets = vi.fn<BoardExport['drawSheets']>();
const reported = vi.fn();
const mayTake = vi.fn<() => boolean>();

const view = { x: 0, y: 0, width: 1, height: 1 };
const drawing: Drawing = { title: null, view, groups: [], reading: [], order: [] };
const widths = { a4: 210, a3: 297, letter: 216 };
/** The place on the board says which one it is. */
const sheetOf = (paper: Paper, index: number): Sheet => ({
  drawing,
  view: { ...view, x: index },
  paper: { width: widths[paper], height: 1 },
  picture: { width: 1, height: 1 },
});

/** Every drawing needs so many sheets once it is spread out. */
function open(count: number) {
  const sheetsOf: BoardExport['sheetsOf'] = (all, paper, isSpread) =>
    all.flatMap(() => Array.from({ length: isSpread ? count : 1 }, (_, i) => sheetOf(paper, i)));
  const source = shallowRef<Parameters<typeof usePrinting>[0]['value']>({ sheetsOf, drawSheets });
  const drawings = shallowRef<readonly Drawing[] | null>([drawing]);
  return {
    source,
    drawings,
    ...usePrinting(source, drawings, { paper: 'a4', isSpread: true }, mayTake),
  };
}

beforeEach(() => {
  printed.mockReset().mockResolvedValue();
  drawSheets
    .mockReset()
    .mockImplementation((sheets) => Promise.resolve(sheets.map(() => new Blob())));
  reported.mockReset();
  mayTake.mockReset().mockReturnValue(true);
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

  const sheets = printed.mock.lastCall?.[0].map(({ sheet }) => sheet);
  expect(hasOpened).toBe(true);
  expect(sheets?.map((sheet) => sheet.view.x)).toEqual([0, 1, 2]);
  expect(isPreparing.value).toBe(false);
});

it('SVE-09 AK3: with another paper chosen should lay the sheets out again', () => {
  const { paper, isSpread, sheets } = open(3);
  const before = sheets.value.length;

  paper.value = 'a3';
  isSpread.value = false;

  expect(before).toBe(3);
  expect(sheets.value).toEqual([sheetOf('a3', 0)]);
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
  const drawn = Promise.withResolvers<Blob[]>();
  drawSheets.mockReturnValueOnce(drawn.promise);
  const { print } = open(1);
  const first = print(look);

  await expect(print(look)).resolves.toBe(false);

  drawn.resolve([new Blob()]);
  await expect(first).resolves.toBe(true);
  expect(printed).toHaveBeenCalledOnce();
});

it('SVE-09 AK1: with a sheet that cannot be drawn should say so and allow another attempt', async () => {
  drawSheets.mockRejectedValueOnce(new Error('too large'));
  const { print, hasFailed, isPossible } = open(1);
  const first = await print(look);
  const after = [hasFailed.value, isPossible.value];

  const second = await print(look);

  expect([first, ...after]).toEqual([false, true, true]);
  expect([second, hasFailed.value]).toEqual([true, false]);
  expect(reported).toHaveBeenCalledOnce();
});

it.each([
  ['nothing different', true, true, true],
  ['something hidden', false, true, false],
  ['the board opened again', true, false, false],
])(
  'WRK-13 AK2: with %s by the time the sheets go to the printer should tell whether they may',
  async (_event, isAllowed, isSame, expected) => {
    const { print, source } = open(1);
    await print(look);
    const mayPrint = printed.mock.lastCall?.[1];

    mayTake.mockReturnValue(isAllowed);
    source.value = isSame ? source.value : null;

    expect(mayPrint?.()).toBe(expected);
  },
);
