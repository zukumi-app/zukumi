import { describe, expect, it, vi } from 'vitest';
import type { EngineLabels } from '../contract.ts';
import type { TextPart } from '../kinds/kind-view.ts';
import { testObject } from '../test-support.ts';
import { plainParagraph } from '../text/index.ts';
import { Mirror, type MirroredObject, type MirrorLook } from './mirror.ts';
import { createTestSign, type TestElement } from './test-support.ts';
import { range } from '../range.ts';

const labels: EngineLabels = {
  canvas: 'Board',
  describe: ({ id }) => `Note ${id}`,
  total: (count) => `${String(count)} objects`,
};
const look: MirrorLook = {
  labels,
  language: 'en',
  toScreen: (rect) => rect,
  partsOf: () => null,
};
const nothing: ReadonlySet<string> = new Set();

/** Notes in a row, so that the order for reading is the one of their numbers. */
function note(number: number, changes: Partial<MirroredObject> = {}): MirroredObject {
  const id = String(number);
  const rect = { x: number * 300, y: 0, width: 200, height: 200 };
  return { id, rect, parent: null, object: testObject(id, 'note'), ...changes };
}

function setUp() {
  const { sign, seen } = createTestSign();
  const onFocus = vi.fn<(...given: unknown[]) => void>();
  const mirror = new Mirror(sign, onFocus);
  const show = (
    visible: readonly MirroredObject[],
    {
      focus = null,
      selection = nothing,
    }: { focus?: MirroredObject | null; selection?: ReadonlySet<string> } = {},
  ): void => {
    mirror.update(visible, focus, selection, look);
  };
  const [total, list] = seen.children;
  if (total === undefined || list === undefined) throw new Error('The mirror has no elements.');
  const names = (): (string | undefined)[] =>
    list.children.map(({ attributes }) => attributes.get('aria-label'));
  return { mirror, show, seen, total, list, names, onFocus };
}

it('BAR-01 AK2: with the focus set on an element from outside should name its object', () => {
  const { show, list, onFocus } = setUp();
  show([note(0), note(1)]);

  // A screen reader does the same to a real element.
  const [, second] = list.children;
  if (second === undefined) throw new Error('The second object has no element');
  second.focus();

  expect(onFocus).toHaveBeenCalledExactlyOnceWith('1');
});

it('BAR-01 AK1: with visible objects should name them in reading order', () => {
  const { show, names } = setUp();

  show([note(2), note(0), note(1)]);

  expect(names()).toEqual(['Note 0', 'Note 1', 'Note 2']);
});

it('BAR-01 AK1: with an object selected should mark it as the current one', () => {
  const { show, list } = setUp();
  show([note(0), note(1)], { selection: new Set(['0']) });

  show([note(0), note(1)], { selection: new Set(['1']) });

  expect(list.children.map(({ attributes }) => attributes.get('aria-current'))).toEqual([
    undefined,
    'true',
  ]);
});

/** One of each. */
const parts: readonly TextPart[] = [
  { type: 'words', level: 2, paragraphs: [plainParagraph('Party')] },
  { type: 'words', level: 0, paragraphs: [plainParagraph('On Saturday.')] },
  {
    type: 'words',
    level: 0,
    paragraphs: [
      { ...plainParagraph('Tables'), list: { list: 'number', level: 0 }, number: 3 },
      { ...plainParagraph('Chairs'), list: { list: 'bullet', level: 1 } },
      { ...plainParagraph('Twelve'), list: { list: 'bullet', level: 1 }, goesOn: true },
    ],
  },
  { type: 'table', rows: [[plainParagraph('What')], [plainParagraph('Cake')]], sides: [] },
  { type: 'separator' },
  { type: 'code', label: plainParagraph('ts'), paragraphs: [plainParagraph('let cake;')] },
  {
    type: 'quote',
    parts: [{ type: 'words', level: 0, paragraphs: [plainParagraph('Bring lamps.')] }],
  },
];

describe('with a text whose signs have a meaning', () => {
  /** What a screen reader finds in an element. */
  const toldIn = (element: TestElement | undefined): unknown[] =>
    (element?.children ?? []).map((child) => [
      ...['role', 'aria-level'].flatMap((name) => child.attributes.get(name) ?? []),
      ...(child.textContent === '' ? [] : [child.textContent]),
      ...toldIn(child),
    ]);

  it('should offer its headings, lists, tables, code and quotes once it is chosen', () => {
    const { mirror, list } = setUp();

    mirror.focus(note(0), true, { ...look, partsOf: () => parts });

    expect(toldIn(list.children[0])).toEqual([
      [
        'document',
        ['heading', '2', 'Party'],
        ['paragraph', 'On Saturday.'],
        [
          'list',
          ['listitem', '1', '3. Tables'],
          ['listitem', '2', 'Chairs', ['paragraph', 'Twelve']],
        ],
        ['table', ['row', ['columnheader', 'What']], ['row', ['cell', 'Cake']]],
        ['separator'],
        ['paragraph', 'ts'],
        ['code', ['paragraph', 'let cake;']],
        ['blockquote', ['paragraph', 'Bring lamps.']],
      ],
    ]);
  });

  it('should only name it once something else is chosen', () => {
    const { mirror, list } = setUp();
    mirror.focus(note(0), true, { ...look, partsOf: () => parts });

    mirror.focus(note(0), false, { ...look, partsOf: () => parts });

    expect(toldIn(list.children[0])).toEqual([]);
  });
});

it('with boxes in a text should say which are ticked', () => {
  const { mirror, list } = setUp();
  const done = { list: 'check', level: 0, checked: true } as const;
  const item = { text: 'Lamps', runs: [], list: done, direction: null, number: null };

  mirror.focus(note(0), true, {
    ...look,
    partsOf: () => [{ type: 'words', level: 0, paragraphs: [item] }],
  });

  const box = list.children[0]?.children[0]?.children[0]?.children[0]?.children[0];
  expect(['role', 'aria-checked'].map((name) => box?.attributes.get(name))).toEqual([
    'checkbox',
    'true',
  ]);
  expect(box?.textContent).toBe('Lamps');
});

it('BAR-01 AK1: with an object out of view again should take its element away', () => {
  const { show, names } = setUp();
  show([note(0), note(1)]);

  show([note(1)]);

  expect(names()).toEqual(['Note 1']);
});

it('BAR-01 AK1: with a new object in between should keep the elements that are there', () => {
  const { show, names, list } = setUp();
  show([note(0), note(2)]);
  const before = [...list.children];

  show([note(0), note(1), note(2)]);

  expect(names()).toEqual(['Note 0', 'Note 1', 'Note 2']);
  expect([list.children[0] === before[0], list.children[2] === before[1]]).toEqual([true, true]);
  // An element that is put somewhere again would lose the focus.
  expect(before.map(({ placed }) => placed)).toEqual([1, 1]);
});

it('BAR-04 AK3: with the focus on an object listed out of order should order the others around it', () => {
  const { mirror, show, names, list } = setUp();
  show([note(2), note(3)]);
  mirror.focus(note(1), true, look);
  const focused = list.children.at(-1);

  show([note(0), note(1), note(2), note(3)], { focus: note(1) });

  expect(names()).toEqual(['Note 0', 'Note 1', 'Note 2', 'Note 3']);
  // An element that is put somewhere again would lose the focus.
  expect([list.children[1] === focused, focused?.placed]).toEqual([true, 1]);
});

it('BAR-01 AK1: with a tiny object should still give it a place that can be found', () => {
  const { show, list } = setUp();

  show([note(0, { rect: { x: 10.4, y: 20.6, width: 0.2, height: 0 } })]);

  expect(list.children[0]?.style.cssText).toContain('left:10px;top:21px;width:1px;height:1px');
});

it('BAR-01 AK1: with the focus outside of the view should list that object as well', () => {
  const { show, names } = setUp();

  show([note(0)], { focus: note(7) });

  expect(names()).toEqual(['Note 0', 'Note 7']);
});

it('BAR-01 AK6: with too many objects should list those around the focus and say how many there are', () => {
  const { show, names, total } = setUp();
  const many = range(900).map((index) => note(index));

  show(many, { focus: note(500) });

  expect([names()[0], names().at(-1)]).toEqual(['Note 350', 'Note 650']);
  expect(total.textContent).toBe('900 objects');
});

it('BAR-01 AK6: with few objects again should not name a number any more', () => {
  const { show, total } = setUp();
  show(range(900).map((index) => note(index)));

  show([note(0)]);

  expect(total.textContent).toBe('');
});

describe('focus', () => {
  it('BAR-04 AK3: with an object that has no element yet should create it and focus it', () => {
    const { mirror, list, names } = setUp();

    mirror.focus(note(3), true, look);

    expect(names()).toEqual(['Note 3']);
    expect(list.children[0]?.focused).toBe(1);
  });

  it('BAR-04 AK3: with an object that has no element yet should give it its place at once', () => {
    const { mirror, list } = setUp();

    mirror.focus(note(3), true, look);

    expect(list.children[0]?.style.cssText).toContain(
      'left:900px;top:0px;width:200px;height:200px',
    );
  });

  it('BAR-04 AK3: with no object should focus the canvas itself', () => {
    const { mirror, seen } = setUp();

    mirror.focus(null, false, look);

    expect(seen.focused).toBe(1);
  });
});
