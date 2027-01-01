import { tokens } from '@zukumi/design';
import type { Language, PropsByKind } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { DrawItem } from '../kinds/draw-item.ts';
import type { TextPart, TextReading } from '../kinds/kind-view.ts';
import { roundedPath } from '../kinds/paths.ts';
import { lineHeightOf, plainParagraph } from '../text/index.ts';
import { richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Scene } from './scene.ts';
import type { SceneObject } from './scene-object.ts';

const EM = 20;
const CHARACTERS = '# Party\nOn Saturday';
const PARTS: readonly TextPart[] = [
  { type: 'words', level: 1, paragraphs: [plainParagraph('Party')] },
  { type: 'words', level: 0, paragraphs: [plainParagraph('On Saturday')] },
];

/** The same for all boards, as on a page. */
const TOOLS = { measure: testMeasure, splitWord: () => [] };

interface Board {
  readonly scene: Scene;
  /** What somebody has found out about the text from now on. */
  readonly find: (reading: TextReading | null) => void;
  readonly entry: () => SceneObject;
  /** Everything on the sheet, after the sheet itself. */
  readonly items: () => readonly DrawItem[];
  readonly words: () => { words: string; size: number }[];
}

/** One text whose signs have a meaning. */
function setUp(
  reading: TextReading | null,
  {
    props = {},
    language = 'en',
    characters = CHARACTERS,
  }: { props?: Partial<PropsByKind['text']>; language?: Language; characters?: string } = {},
): Board {
  let found = reading;
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools(TOOLS);
  scene.setCaptionTools({ language, personName: () => null, readingOf: () => found });
  const form = { readAs: 'markdown', sizing: 'fixed', width: 440, fontSize: EM } as const;
  scene.load(new TestDocument(testObject('a', 'text', { ...form, ...props }, characters)));

  const entry = (): SceneObject => {
    const known = scene.get('a');
    if (known === undefined) throw new Error('There is no such object.');
    scene.layOut(known);
    return known;
  };
  const items = (): readonly DrawItem[] => scene.groupOf(entry()).items.slice(1);
  return {
    ...{ scene, entry, items },
    find: (next) => {
      found = next;
      scene.refreshCaptions(['a']);
    },
    words: () =>
      textsIn(items()).map(({ text }) => ({
        words: text.paragraphs.join('\n'),
        size: text.layout.fontSize,
      })),
  };
}

function textsIn(items: readonly DrawItem[]): Extract<DrawItem, { type: 'text' }>[] {
  return items.filter((item) => item.type === 'text');
}

const asWritten = [{ words: CHARACTERS, size: EM }];
const asPage = [
  { words: 'Party', size: 1.7 * EM },
  { words: 'On Saturday', size: EM },
];

describe('a text whose signs have a meaning', () => {
  it('with its parts known should show these in place of the characters', () => {
    const { words } = setUp({ parts: PARTS });

    expect(words()).toEqual(asPage);
  });

  it('with nobody knowing its parts yet should keep a sheet free that is as high as its characters', () => {
    const { items, entry } = setUp({ parts: [] });

    expect(items()).toEqual([]);
    expect(entry().box.height).toBe(2 * lineHeightOf(EM) + 2 * EM);
  });

  it.each([
    ['nothing to find out', null],
    ['parts of other characters', { parts: PARTS, isOutdated: true }],
  ])('with %s should show its characters', (_, reading) => {
    const { words } = setUp(reading);

    expect(words()).toEqual(asWritten);
  });

  it('with a field that only waits for the first character should still show its parts', () => {
    const { scene, words } = setUp({ parts: PARTS });
    const waiting = { object: 'a', field: 'text', content: richText(CHARACTERS), isWaiting: true };

    scene.setWriting(waiting);

    expect(words()).toEqual(asPage);
  });

  it('with its parts found out later should show them from then on', () => {
    const { find, words } = setUp(null);
    const before = words();

    find({ parts: PARTS });

    expect([before, words()]).toEqual([asWritten, asPage]);
  });
});

it('with a line written since its parts were found should lead to the same words', () => {
  const reading = { parts: PARTS, foundIn: CHARACTERS };
  const { scene, entry } = setUp(reading, { characters: `Soon\n${CHARACTERS}` });

  expect(scene.writtenAt(entry(), { x: 0, y: 0 })).toEqual({ paragraph: 1, at: 0 });
});

describe('the sheet of a text whose signs have a meaning', () => {
  it('while somebody writes in it should be left to them and keep its height', () => {
    const { scene, items, entry } = setUp({ parts: PARTS });
    const before = entry().box;

    scene.setWriting({ object: 'a', field: 'text', content: richText(CHARACTERS) });

    expect(items()).toEqual([]);
    expect(entry().box).toEqual(before);
  });

  it('with nobody knowing the parts of several texts yet should be as high as its own characters', () => {
    const unread = { parts: [] };

    const [long, short] = [CHARACTERS, 'Party'].map((characters) => setUp(unread, { characters }));

    expect(long?.entry().box.height).toBe(2 * lineHeightOf(EM) + 2 * EM);
    expect(short?.entry().box.height).toBe(lineHeightOf(EM) + 2 * EM);
  });

  it('with empty lines that its page leaves out should be as high as while somebody writes in it', () => {
    const characters = CHARACTERS.replace('\n', '\n'.repeat(10));
    const { scene, entry } = setUp({ parts: PARTS }, { characters });
    const before = entry().box;

    scene.setWriting({ object: 'a', field: 'text', content: richText(characters) });

    expect(before.height).toBe(11 * lineHeightOf(EM) + 2 * EM);
    expect(entry().box).toEqual(before);
  });

  it('with a page higher than its characters should still show characters on a sheet of that height', () => {
    const { find, entry } = setUp({ parts: [...PARTS, ...PARTS] });
    const before = entry().box.height;

    find({ parts: [...PARTS, ...PARTS], isOutdated: true });

    expect(entry().box.height).toBe(before);
  });
});

describe('a program', () => {
  const program: TextPart = {
    type: 'code',
    label: null,
    paragraphs: CHARACTERS.split('\n').map((line) => plainParagraph(line)),
  };

  it.each([
    ['its parts known', { parts: [program] }],
    ['its plugin switched off', null],
  ])('with %s should stand in smaller letters that are equally wide', (_, reading) => {
    const { items, words, entry } = setUp(reading, { props: { readAs: 'code' } });

    const [text] = textsIn(items());
    const looks = text?.text.layout.lines.flatMap(({ parts }) =>
      parts.map(({ look }) => look.face),
    );

    expect(words()).toEqual([{ words: CHARACTERS, size: 0.85 * EM }]);
    expect(new Set(looks)).toEqual(new Set(['mono']));
    expect(entry().box.height).toBe(2 * lineHeightOf(0.85 * EM) + 2 * EM);
  });
});

const LONG = 'Lend ladders, lamps and the big tent to everybody who asks';
const tableOf = (...rows: string[][]) => ({
  type: 'table' as const,
  rows: rows.map((row) => row.map(plainParagraph)),
  sides: [],
});

describe('a table in a text', () => {
  const table = tableOf(['Time', 'What'], ['14:00 to 16:00', LONG]);

  it('should set its cells in columns, and break only what is too wide', () => {
    const { items } = setUp({ parts: [table] });

    const cells = textsIn(items());

    const [first, second] = [EM, cells[1]?.x];
    expect(cells.map(({ x }) => x)).toEqual([first, second, first, second]);
    expect(cells[2]?.text.layout.lines).toHaveLength(1);
    expect(cells[3]?.text.layout.lines.length).toBeGreaterThan(1);
  });

  it('with rows of different lengths should show every cell in its column', () => {
    const rows = [['Time', 'What'], ['14:00'], ['16:00', 'Cake', 'for all']];
    const { items } = setUp({ parts: [tableOf(...rows)] });

    const cells = textsIn(items());

    const [first, second, third] = [cells[0]?.x, cells[1]?.x, cells[5]?.x];
    expect(cells.map(({ text }) => text.paragraphs)).toEqual(rows.flat().map((cell) => [cell]));
    expect(cells.map(({ x }) => x)).toEqual([first, second, first, first, second, third]);
  });

  it('should end within its sheet and draw a line below every row', () => {
    const { items, entry } = setUp({ parts: [table] });

    const lines = items().flatMap((item) => (item.type === 'path' ? [item.path] : []));

    const [right, bottom] = [440 - EM, entry().box.height - EM];
    expect(lines).toEqual([
      [
        ['M', EM, expect.any(Number)],
        ['L', right, expect.any(Number)],
      ],
      [
        ['M', EM, bottom],
        ['L', right, bottom],
      ],
    ]);
  });

  it('with a board in Arabic should begin at the right', () => {
    const { items } = setUp({ parts: [table] }, { language: 'ar' });

    const [first, second] = textsIn(items());

    expect(first?.x).toBeGreaterThan(second?.x ?? Infinity);
  });

  it('with less room than its columns would take should still show every cell', () => {
    const { words } = setUp({ parts: [table] }, { props: { width: 60 } });

    expect(words().map((cell) => cell.words)).toEqual(['Time', 'What', '14:00 to 16:00', LONG]);
  });
});

it('with code in a sentence should ask for the letters it needs', () => {
  const sentence = plainParagraph('Call endTheParty');
  const runs = sentence.runs.map((run) => ({ ...run, face: 'mono' as const }));
  const { scene, words } = setUp({
    parts: [{ type: 'words', level: 0, paragraphs: [{ ...sentence, runs }] }],
  });
  const asked: string[] = [];
  scene.setTextTools({
    ...TOOLS,
    onLaterFace: (face) => {
      asked.push(face);
    },
  });

  words();

  expect(asked).toEqual(['mono']);
});

it('with a side given for a column of a table should set its words there, also in the head', () => {
  const table = tableOf(['Cakes', 'Who'], ['12', 'Kim']);
  const { items } = setUp({ parts: [{ ...table, sides: ['end', null] }] });

  const freeBehind = textsIn(items()).map(({ text: { boxWidth, layout } }) => {
    const [line] = layout.lines;
    return boxWidth - (line?.inset ?? 0) - (line?.width ?? 0);
  });

  expect([freeBehind[0], freeBehind[2]]).toEqual([0, 0]);
  expect(Math.min(freeBehind[1] ?? 0, freeBehind[3] ?? 0)).toBeGreaterThan(0);
});

describe('code in a text', () => {
  const lines = ['if (isLate) {', '  endTheSummerPartyAtOnce();'];
  const code: TextPart = {
    type: 'code',
    label: plainParagraph('ts'),
    paragraphs: lines.map((line) => plainParagraph(line)),
  };

  it('should stand in a box across the sheet, below the name of its language', () => {
    const { items, entry } = setUp({ parts: [code] });

    const [box, ...texts] = items();

    const area = { x: EM, y: EM, width: 440 - 2 * EM, height: entry().box.height - 2 * EM };
    const path = roundedPath(area, tokens.rounded.sm);
    expect(box).toEqual({ type: 'path', path, fill: 'sunken', stroke: null });
    expect(textsIn(texts).map(({ text, color }) => [text.paragraphs, color])).toEqual([
      [['ts'], 'ink-soft'],
      [lines, 'ink'],
    ]);
    expect(textsIn(texts).map(({ text }) => text.layout.face)).toEqual([undefined, 'mono']);
  });

  it('with less room than a line takes should break it without a hyphen', () => {
    const { scene, items } = setUp({ parts: [code] }, { props: { width: 200 } });
    scene.setTextTools({ ...TOOLS, splitWord: () => [{ offset: 6, joint: false, poor: false }] });

    const [, text] = textsIn(items());

    expect(text?.text.layout.lines.length).toBeGreaterThan(lines.length);
    expect(text?.text.layout.lines.filter(({ hyphen }) => hyphen)).toEqual([]);
  });

  it('within a quote should keep its box', () => {
    const { items } = setUp({ parts: [{ type: 'quote', parts: [code] }] });

    expect(items()[1]).toMatchObject({ type: 'path', fill: 'sunken' });
  });
});

it('with a line between two parts should draw it across the sheet, halfway between them', () => {
  const { items } = setUp({ parts: [...PARTS.slice(1), { type: 'separator' }, ...PARTS.slice(1)] });

  const [above, line, below] = items();

  const [top, bottom] = [above, below].map((item) => (item?.type === 'text' ? item.y : NaN));
  const middle = ((top ?? NaN) + lineHeightOf(EM) + (bottom ?? NaN)) / 2;
  expect(line).toMatchObject({
    type: 'path',
    path: [
      ['M', EM, middle],
      ['L', 440 - EM, middle],
    ],
  });
});

describe('a quote in a text', () => {
  const quote: TextPart = { type: 'quote', parts: PARTS };

  it('should stand behind a line as high as all that is in it', () => {
    const { items } = setUp({ parts: [quote] });

    const [line, ...others] = items();

    const height = lineHeightOf(1.7 * EM) + 0.6 * EM + lineHeightOf(EM);
    const path = [
      ['M', EM + 1.5, EM],
      ['L', EM + 1.5, EM + height],
    ];
    const stroke = { color: 'frame-line', width: 3, style: 'solid' };
    expect(line).toEqual({ type: 'path', path, fill: null, stroke });
    expect(textsIn(others).map(({ x }) => x)).toEqual([2 * EM, 2 * EM]);
  });

  it('with a board in Arabic should have this line at the right', () => {
    const { items } = setUp({ parts: [quote] }, { language: 'ar' });

    const [line, ...others] = items();

    expect(line).toMatchObject({
      path: [
        ['M', 440 - EM - 1.5, EM],
        ['L', 440 - EM - 1.5, expect.any(Number)],
      ],
    });
    expect(textsIn(others).map(({ x }) => x)).toEqual([EM, EM]);
  });
});
