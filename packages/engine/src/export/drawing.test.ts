import type { BoardObject, ObjectKind } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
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
  tools: Pick<DrawingTools, 'votes'>,
  target: ExportTarget,
  ...objects: BoardObject[]
): Promise<Drawing | null> {
  const drawing = new BoardDrawing(new TestDocument(...objects), {
    ...tools,
    text,
    language: 'de',
    personName: () => null,
    describe: ({ kind }) => (kind === 'sticker' ? { text: kind, language: 'en' } : null),
    onError: (error) => {
      throw error;
    },
  });
  return drawing.draw(target);
}

function at(
  id: string,
  kind: ObjectKind,
  x: number,
  y: number,
  { content = '', parent = null }: { content?: string; parent?: string | null } = {},
): BoardObject {
  return testObject(id, kind, { x, y, parent, order: `V${id}` }, content);
}

const idsOf = (drawing: Drawing | null) => drawing?.groups.map(({ object }) => object);

describe('contents', () => {
  it('SVE-05 AK1: with the whole board should show every object with some room around', async () => {
    const drawing = await draw({ type: 'board' }, at('a', 'note', 0, 0), at('b', 'note', 500, 300));

    expect(idsOf(drawing)).toEqual(['a', 'b']);
    expect(drawing?.view).toEqual({ x: -24, y: -24, width: 748, height: 548 });
  });

  it('SVE-05 AK1: with an empty board should have nothing to draw', async () => {
    expect(await draw({ type: 'board' })).toBeNull();
  });

  it('SVE-05 AK1: with a selection should leave out everything else', async () => {
    const drawing = await draw(
      { type: 'selection', objects: ['b'] },
      at('a', 'note', 0, 0),
      at('b', 'note', 100, 100),
    );

    expect(idsOf(drawing)).toEqual(['b']);
  });

  it('SVE-05 AK4: with an area should show what it touches and end at its edges', async () => {
    const area = { x: 150, y: 50, width: 300, height: 100 };

    const drawing = await draw(
      { type: 'area', area },
      at('a', 'note', 0, 0),
      at('b', 'note', 250, 0),
      at('c', 'note', 700, 0),
    );

    expect(idsOf(drawing)).toEqual(['a', 'b']);
    expect(drawing?.view).toEqual(area);
    expect(drawing?.title).toBeNull();
  });

  it('SVE-05 AK4: with an area without any object should have nothing to draw', async () => {
    const area = { x: 1_000, y: 1_000, width: 300, height: 100 };

    expect(await draw({ type: 'area', area }, at('a', 'note', 0, 0))).toBeNull();
  });

  it('SVE-05 AK1: with a selected frame should bring along what lies in it', async () => {
    const drawing = await draw(
      { type: 'selection', objects: ['a'] },
      at('a', 'frame', 0, 0),
      at('b', 'note', 50, 50, { parent: 'a' }),
      at('c', 'note', 60, 60),
    );

    expect(idsOf(drawing)).toEqual(['a', 'b']);
  });

  it('SVE-05 AK1: with a frame should show exactly its area and everything in it', async () => {
    const drawing = await draw(
      { type: 'frame', frame: 'a' },
      at('a', 'frame', 100, 100, { content: 'Plan' }),
      at('b', 'note', 150, 150, { parent: 'a' }),
      at('c', 'note', 160, 160),
      at('d', 'note', 5000, 160),
    );

    expect(idsOf(drawing)).toEqual(['a', 'b', 'c']);
    expect(drawing).toMatchObject({ title: 'Plan', view: { x: 100, y: 100 } });
  });

  it('with a frame that somebody has deleted should have nothing to draw', async () => {
    expect(await draw({ type: 'frame', frame: 'x' }, at('a', 'note', 0, 0))).toBeNull();
  });
});

describe('reading', () => {
  it('SVE-06 AK2: with objects in another order of layers should read them line by line', async () => {
    const drawing = await draw(
      { type: 'board' },
      at('a', 'note', 0, 600, { content: 'drei' }),
      at('b', 'note', 300, 0, { content: 'zwei' }),
      at('c', 'note', 0, 0, { content: 'eins' }),
    );

    expect(drawing?.reading.map(({ object }) => object)).toEqual(['c', 'b', 'a']);
  });

  it('SVE-06 AK2: with a frame should read its title as a heading before its contents', async () => {
    const drawing = await draw(
      { type: 'board' },
      at('a', 'note', 50, 50, { content: 'Holz', parent: 'f' }),
      at('f', 'frame', 0, 0, { content: 'Plan' }),
    );

    expect(drawing?.reading).toEqual([
      { object: 'f', role: 'heading', alternative: null },
      { object: 'a', role: 'paragraph', alternative: null },
    ]);
  });

  it('SVE-06 AK2: with an object without text should say what it shows', async () => {
    const drawing = await draw({ type: 'board' }, at('a', 'sticker', 0, 0));

    expect(drawing?.reading).toEqual([
      { object: 'a', role: 'figure', alternative: { text: 'sticker', language: 'en' } },
    ]);
  });

  it('SVE-06 AK2: with an empty shape should leave it out, because it only decorates', async () => {
    const drawing = await draw({ type: 'board' }, at('a', 'shape', 0, 0));

    expect(drawing?.reading).toEqual([]);
  });
});

it('WRK-04 AK2: with the sheet of a hidden note should contain no text', async () => {
  const drawing = await draw({ type: 'board' }, at('a', 'hidden_sheet', 0, 0));

  const types = drawing?.groups.flatMap(({ items }) => items.map(({ type }) => type));
  expect(types).toContain('paper');
  expect(types).not.toContain('text');
});

it('SVE-05: with an image on two frames should ask for its picture once', async () => {
  const drawing = await draw({ type: 'board' }, testObject('a', 'image', { media: 'm' }));

  expect(picturesIn([drawing, drawing].filter((one) => one !== null))).toEqual(['m']);
});

it('SVE-06 AK1: with bold text should ask for this face, and always for the regular one', async () => {
  const object = at('a', 'text', 0, 0);
  const { content } = richText('Holz');
  const bold = content.map((paragraph) => ({
    ...paragraph,
    content: [{ type: 'text' as const, text: 'Holz', marks: [{ type: 'bold' as const }] }],
  }));
  const [field] = Object.values(object.texts);
  if (field === undefined) throw new Error('A text has a field.');
  const written = {
    ...object,
    texts: { text: { ...field, content: { type: 'doc', content: bold } } },
  };

  const drawing = await draw({ type: 'board' }, written as BoardObject);

  expect(facesIn(drawing === null ? [] : [drawing])).toEqual(new Set(['regular', 'bold']));
});

describe('votes', () => {
  it('WRK-07 AK5: with the result of a vote should show the number above everything else', async () => {
    const drawing = await drawWith(
      { votes },
      { type: 'board' },
      at('a', 'note', 0, 0, { content: 'Holz' }),
      at('b', 'note', 100, 0, { content: 'Leim' }),
    );

    expect(idsOf(drawing)).toEqual(['a', 'b', 'a-votes']);
    const mark = drawing?.groups.at(-1);
    expect(mark?.bounds).toEqual({ x: 176, y: 193, width: 24, height: 24 });
    expect(
      mark?.items.flatMap((item) => (item.type === 'text' ? item.text.paragraphs : [])),
    ).toEqual(['3']);
  });

  it('WRK-07 AK5: with the result of a vote should say it right after the note', async () => {
    const drawing = await drawWith(
      { votes },
      { type: 'board' },
      at('a', 'note', 0, 0, { content: 'Holz' }),
      at('b', 'note', 300, 0, { content: 'Leim' }),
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
      at('a', 'note', 0, 0),
      at('b', 'note', 300, 0),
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
