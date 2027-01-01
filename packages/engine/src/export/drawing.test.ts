import type { BoardObject, ObjectKind, RichText } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { plainParagraph } from '../text/index.ts';
import { looseObject, richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
import {
  BoardDrawing,
  type Drawing,
  type DrawingTools,
  type ExportTarget,
  facesIn,
  picturesIn,
} from './drawing.ts';

const text = { measure: testMeasure, splitWord: () => [] };

const votes = new Map([
  ['a', { text: '3', alternative: { text: '3 votes', language: 'en' } }],
] as const);

function draw(target: ExportTarget, ...objects: BoardObject[]): Promise<Drawing | null> {
  return drawWith({}, target, ...objects);
}

function drawWith(
  tools: Partial<Pick<DrawingTools, 'votes' | 'describe' | 'readingOf'>>,
  target: ExportTarget,
  ...objects: BoardObject[]
): Promise<Drawing | null> {
  const drawing = new BoardDrawing(new TestDocument(...objects), {
    text,
    language: 'de',
    personName: () => null,
    describe: ({ kind }) =>
      kind === 'sticker' || kind === 'connector' ? { text: kind, language: 'en' } : null,
    onError: (error) => {
      throw error;
    },
    ...tools,
  });
  return drawing.draw(target);
}

function at(
  id: string,
  kind: ObjectKind,
  [x, y]: readonly [number, number],
  { content = '', parent = null }: { content?: string; parent?: string | null } = {},
): BoardObject {
  return testObject(id, kind, { x, y, parent, order: `V${id}` }, content);
}

const idsOf = (drawing: Drawing | null) => drawing?.groups.map(({ object }) => object);

it('SVE-05 AK1: with the whole board should show every object with some room around', async () => {
  const drawing = await draw(
    { type: 'board' },
    at('a', 'note', [0, 0]),
    at('b', 'note', [500, 300]),
  );

  expect(idsOf(drawing)).toEqual(['a', 'b']);
  expect(drawing?.view).toEqual({ x: -24, y: -24, width: 748, height: 548 });
});

it('SVE-05 AK1: with an empty board should have nothing to draw', async () => {
  expect(await draw({ type: 'board' })).toBeNull();
});

it('with a text whose signs have a meaning should draw what the board shows', async () => {
  const paragraphs = [plainParagraph('Party')];
  const readingOf = () => ({ parts: [{ type: 'words', level: 1, paragraphs } as const] });

  const drawing = await drawWith(
    { readingOf },
    { type: 'board' },
    testObject('a', 'text', { readAs: 'markdown' }, '# Party'),
  );

  const words = drawing?.groups.flatMap(({ items }) =>
    items.flatMap((item) => (item.type === 'text' ? item.text.paragraphs : [])),
  );
  expect(words).toEqual(['Party']);
});

it('SVE-05 AK1: with a selection should leave out everything else', async () => {
  const drawing = await draw(
    { type: 'selection', objects: ['b'] },
    at('a', 'note', [0, 0]),
    at('b', 'note', [100, 100]),
  );

  expect(idsOf(drawing)).toEqual(['b']);
});

it('SVE-05 AK4: with an area should show what it touches and end at its edges', async () => {
  const area = { x: 150, y: 50, width: 300, height: 100 };

  const drawing = await draw(
    { type: 'area', area },
    at('a', 'note', [0, 0]),
    at('b', 'note', [250, 0]),
    at('c', 'note', [700, 0]),
  );

  expect(idsOf(drawing)).toEqual(['a', 'b']);
  expect(drawing?.view).toEqual(area);
  expect(drawing?.title).toBeNull();
});

it('SVE-05 AK4: with an area without any object should have nothing to draw', async () => {
  const area = { x: 1_000, y: 1_000, width: 300, height: 100 };

  expect(await draw({ type: 'area', area }, at('a', 'note', [0, 0]))).toBeNull();
});

it('SVE-05 AK1: with a selected frame should bring along what lies in it', async () => {
  const drawing = await draw(
    { type: 'selection', objects: ['a'] },
    at('a', 'frame', [0, 0]),
    at('b', 'note', [50, 50], { parent: 'a' }),
    at('c', 'note', [60, 60]),
  );

  expect(idsOf(drawing)).toEqual(['a', 'b']);
});

it('SVE-05 AK1: with a frame should show exactly its area and everything in it', async () => {
  const drawing = await draw(
    { type: 'frame', frame: 'a' },
    at('a', 'frame', [100, 100], { content: 'Plan' }),
    at('b', 'note', [150, 150], { parent: 'a' }),
    at('c', 'note', [160, 160]),
    at('d', 'note', [5000, 160]),
  );

  expect(idsOf(drawing)).toEqual(['a', 'b', 'c']);
  expect(drawing).toMatchObject({ title: 'Plan', view: { x: 100, y: 100 } });
});

it('with a frame that somebody has deleted should have nothing to draw', async () => {
  expect(await draw({ type: 'frame', frame: 'x' }, at('a', 'note', [0, 0]))).toBeNull();
});

describe('reading', () => {
  it('SVE-06 AK2: with objects in another order of layers should read them line by line', async () => {
    const drawing = await draw(
      { type: 'board' },
      at('a', 'note', [0, 600], { content: 'drei' }),
      at('b', 'note', [300, 0], { content: 'zwei' }),
      at('c', 'note', [0, 0], { content: 'eins' }),
    );

    expect(drawing?.reading.map(({ object }) => object)).toEqual(['c', 'b', 'a']);
  });

  it('SVE-06 AK2: with a frame should read its title as a heading before its contents', async () => {
    const drawing = await draw(
      { type: 'board' },
      at('a', 'note', [50, 50], { content: 'Holz', parent: 'f' }),
      at('f', 'frame', [0, 0], { content: 'Plan' }),
    );

    expect(drawing?.reading).toEqual([
      { object: 'f', role: 'heading', alternative: null },
      { object: 'a', role: 'paragraph', alternative: null },
    ]);
  });

  it('SVE-06 AK2: with an object without text should say what it shows', async () => {
    const drawing = await draw({ type: 'board' }, at('a', 'sticker', [0, 0]));

    expect(drawing?.reading).toEqual([
      { object: 'a', role: 'figure', alternative: { text: 'sticker', language: 'en' } },
    ]);
  });

  it('SVE-06 AK2: with an empty shape should leave it out, because it only decorates', async () => {
    const drawing = await draw({ type: 'board' }, at('a', 'shape', [0, 0]));

    expect(drawing?.reading).toEqual([]);
  });
});

it('WRK-04 AK2: with the sheet of a hidden note should contain no text', async () => {
  const drawing = await draw({ type: 'board' }, at('a', 'hidden_sheet', [0, 0]));

  const types = drawing?.groups.flatMap(({ items }) => items.map(({ type }) => type));
  expect(types).toContain('paper');
  expect(types).not.toContain('text');
});

it('SVE-05: with an image on two frames should ask for its picture once', async () => {
  const drawing = await draw({ type: 'board' }, testObject('a', 'image', { media: 'm' }));

  expect(picturesIn([drawing, drawing].filter((one) => one !== null))).toEqual(['m']);
});

it('SVE-06 AK1: with bold text should ask for this face, and always for the regular one', async () => {
  const object = at('a', 'text', [0, 0]);
  const bold = richText('Holz').content.map((paragraph) => ({
    ...paragraph,
    content: [{ type: 'text' as const, text: 'Holz', marks: [{ type: 'bold' as const }] }],
  }));
  const [field] = Object.values(object.texts);
  if (field === undefined) throw new Error('A text has a field.');
  const content: RichText = { type: 'doc', content: bold };
  const written = { ...object, texts: { text: { ...field, content } } };

  const drawing = await draw({ type: 'board' }, written);

  expect(facesIn(drawing === null ? [] : [drawing])).toEqual(new Set(['regular', 'bold']));
});

it('SVE-06 AK1: with code within Markdown should ask for the face of code', async () => {
  const [words, code] = [[plainParagraph('Party')], [plainParagraph('endTheParty();')]];
  const readingOf = () => ({
    parts: [
      { type: 'words', level: 0, paragraphs: words } as const,
      { type: 'code', label: plainParagraph('ts'), paragraphs: code } as const,
    ],
  });

  const drawing = await drawWith(
    { readingOf },
    { type: 'board' },
    testObject('a', 'text', { readAs: 'markdown' }, 'Party'),
  );

  expect(facesIn(drawing === null ? [] : [drawing])).toEqual(new Set(['regular', 'mono']));
});

describe('votes', () => {
  it('WRK-07 AK5: with the result of a vote should show the number above everything else', async () => {
    const drawing = await drawWith(
      { votes },
      { type: 'board' },
      at('a', 'note', [0, 0], { content: 'Holz' }),
      at('b', 'note', [100, 0], { content: 'Leim' }),
    );

    expect(idsOf(drawing)).toEqual(['a', 'b', 'a-votes']);
    const mark = drawing?.groups.at(-1);
    expect(mark?.bounds).toEqual({ x: 176, y: 198, width: 24, height: 24 });
    expect(
      mark?.items.flatMap((item) => (item.type === 'text' ? item.text.paragraphs : [])),
    ).toEqual(['3']);
  });

  it('WRK-07 AK5: with the result of a vote should say it right after the note', async () => {
    const drawing = await drawWith(
      { votes },
      { type: 'board' },
      at('a', 'note', [0, 0], { content: 'Holz' }),
      at('b', 'note', [300, 0], { content: 'Leim' }),
    );

    expect(drawing?.reading.map(({ object, alternative }) => [object, alternative?.text])).toEqual([
      ['a', undefined],
      ['a-votes', '3 votes'],
      ['b', undefined],
    ]);
  });

  it('WRK-07 AK5: with votes for a note outside of the selection should leave them out', async () => {
    const drawing = await drawWith(
      { votes },
      { type: 'selection', objects: ['b'] },
      at('a', 'note', [0, 0]),
      at('b', 'note', [300, 0]),
    );

    expect(idsOf(drawing)).toEqual(['b']);
  });
});

it('NOT-07 AK4: with a board that names the writers should leave their names out', async () => {
  const drawing = await draw(
    { type: 'board' },
    testObject('a', 'note', { author: 'mira' }, 'Holz'),
  );

  const texts = drawing?.groups.flatMap(({ items }) =>
    items.flatMap((item) => (item.type === 'text' ? item.text.paragraphs : [])),
  );
  expect(texts).toEqual(['Holz']);
});

/** The characters that a file would contain, line by line. */
function writtenIn(drawing: Drawing | null): string[] {
  const items = drawing?.groups.flatMap((group) => group.items) ?? [];
  return items.flatMap((item) => {
    if (item.type !== 'text') return [];
    const { paragraphs, layout } = item.text;
    return layout.lines
      .filter(({ parts }) => parts.length > 0)
      .map(({ paragraph, start, end }) => (paragraphs[paragraph] ?? '').slice(start, end));
  });
}

/** Letters of 10 units, on lines of 26. */
const words = (content: string, props: object = {}): BoardObject =>
  looseObject(
    'a',
    'text',
    { x: 0, y: 0, width: 400, fontSize: 20, align: 'start', ...props },
    content,
  );
const area = (x: number, y: number, width: number, height: number): ExportTarget => ({
  type: 'area',
  area: { x, y, width, height },
});

it('SVE-05 AK4: with a line across the edge should keep only the characters in the area', async () => {
  const drawing = await draw(area(-10, 0, 55, 20), words('Budget 2027'));

  expect(writtenIn(drawing)).toEqual(['Budge']);
});

it('SVE-05 AK4: with a line that begins outside should leave the rest where it was', async () => {
  const drawing = await draw(area(70, 0, 500, 20), words('Budget 2027'));

  const [item] = drawing?.groups[0]?.items ?? [];
  expect(writtenIn(drawing)).toEqual(['2027']);
  expect(item?.type === 'text' ? item.text.layout.lines : []).toMatchObject([
    { inset: 70, width: 40 },
  ]);
});

it('SVE-05 AK4: with several lines should keep only those in the area, each at its height', async () => {
  const drawing = await draw(area(0, 30, 400, 10), words('oben\nmitte\nunten'));

  const [item] = drawing?.groups[0]?.items ?? [];
  expect(writtenIn(drawing)).toEqual(['mitte']);
  expect(item?.type === 'text' ? item.text.layout.lines.map(({ width }) => width) : []).toEqual([
    0, 50, 0,
  ]);
});

it('SVE-05 AK4: with a turned text should measure along its lines', async () => {
  // Upside down around its corner, so it leads to the left.
  const drawing = await draw(area(-45, -30, 100, 30), words('Budget 2027', { rotation: 180 }));

  expect(writtenIn(drawing)).toEqual(['Budge']);
});

it('SVE-05 AK4: with Arabic words should keep whole words from the right', async () => {
  const drawing = await draw(area(365, 0, 100, 20), words('سلام عليكم'));

  expect(writtenIn(drawing)).toEqual(['سلام']);
});

it('SVE-05 AK4: with nothing of a text in the area should not contain any of it', async () => {
  const drawing = await draw(area(300, 0, 100, 20), words('Budget 2027'));

  expect(writtenIn(drawing)).toEqual([]);
  expect(drawing?.reading).toEqual([]);
});

it('SVE-05 AK4: with an image across the edge should keep only the part in the area', async () => {
  const crop = { x: 0.5, y: 0, width: 0.5, height: 1 };
  const image = testObject('a', 'image', { x: 0, y: 0, width: 200, height: 100, crop });

  const drawing = await draw(area(150, 50, 300, 300), image);

  expect(drawing?.groups[0]).toMatchObject({
    matrix: [1, 0, 0, 1, 150, 50],
    items: [{ crop: { x: 0.875, y: 0.5, width: 0.125, height: 0.5 }, width: 50, height: 50 }],
  });
});

it('SVE-05 AK4: with an image across the edge should say what its author wrote only if it is whole', async () => {
  const size = { x: 0, y: 0, width: 200, height: 100 };
  const image = testObject('a', 'image', { ...size, alternative: 'Two columns' });
  const inWords: DrawingTools['describe'] = (object) => ({
    text: object.kind === 'image' ? `Image: ${object.props.alternative}` : object.kind,
    language: 'en',
  });
  const spoken = async (target: ExportTarget) => {
    const drawing = await drawWith({ describe: inWords }, target, image);
    return drawing?.reading.map(({ alternative }) => alternative?.text);
  };

  expect(await spoken(area(0, 0, 100, 100))).toEqual(['Image: ']);
  expect(await spoken(area(0, 0, 200, 100))).toEqual(['Image: Two columns']);
  expect(await spoken({ type: 'board' })).toEqual(['Image: Two columns']);
});

it('SVE-05 AK4: with a connector to something outside should not say where it leads', async () => {
  const end = (object: string) => ({ object, anchor: null, x: 0, y: 0 });
  const connector = looseObject('c', 'connector', { start: end('a'), end: end('b') });
  const all = [at('a', 'note', [0, 0]), at('b', 'note', [900, 0]), connector];

  const [part, whole] = [
    await draw(area(-50, -50, 600, 400), ...all),
    await draw({ type: 'board' }, ...all),
  ];

  const read = (drawing: Drawing | null) => drawing?.reading.map(({ object }) => object);
  expect(read(whole)).toContain('c');
  expect(read(part)).not.toContain('c');
});
