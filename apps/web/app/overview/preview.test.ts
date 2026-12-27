import { emptyTextField, encodeStroke, kinds, type BoardObject } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { previewItems, previewView } from './preview';

function note(x: number, y: number, text = ''): BoardObject {
  const id = `${String(x)}/${String(y)}`;
  const content = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
  return {
    id,
    kind: 'note',
    props: { ...kinds.note.defaults(), x, y, order: 'a' },
    texts: { text: { ...emptyTextField(id), content } },
    createdSeq: 1,
    changedSeqs: {},
  } as BoardObject;
}

it('BRD-01 AK2: with a note should show its paper and one bar per line of text', () => {
  const [item] = previewItems([note(0, 0, 'Lend a ladder to a neighbour')]);

  expect(item?.fill).toBe('note-straw');
  expect(item?.rect).toEqual({ x: 0, y: 0, width: 200, height: 200 });
  expect(item?.bars.length).toBeGreaterThan(1);
});

it('with a note without text should show no bars', () => {
  expect(previewItems([note(0, 0)])[0]?.bars).toEqual([]);
});

it('with very long text should keep all bars on the paper', () => {
  const [item] = previewItems([note(0, 0, 'word '.repeat(500))]);

  const lowest = Math.max(...(item?.bars ?? []).map(({ y, height }) => y + height));
  expect(lowest).toBeLessThanOrEqual(200);
});

it('with a single note should not enlarge it beyond a usual screen', () => {
  const view = previewView(previewItems([note(100, 100)]));

  expect(view).toMatchObject({ width: 900, height: 540 });
  expect(view.x + view.width / 2).toBe(200);
});

it('with distant notes should show all of them', () => {
  const view = previewView(previewItems([note(-1000, 0), note(1000, 800)]));

  expect(view).toEqual({ x: -1040, y: -40, width: 2280, height: 1080 });
});

function textObject(kind: 'text' | 'shape', props: object, text: string): BoardObject {
  const base = note(0, 0, text);
  return {
    ...base,
    kind,
    props: { ...kinds[kind].defaults(), x: 0, y: 0, order: 'a', ...props },
  } as BoardObject;
}

it('BRD-01 AK2: with a text should be as high as its lines need', () => {
  const [short, long] = previewItems([
    textObject('text', { width: 400, fontSize: 24 }, 'One line'),
    textObject('text', { width: 400, fontSize: 24 }, 'word '.repeat(60)),
  ]);

  expect(short?.bars).toHaveLength(1);
  expect(long?.rect.height).toBeGreaterThan((short?.rect.height ?? 0) * 3);
});

it('BRD-01 AK2: with a filled shape should write on it as on paper', () => {
  const [item] = previewItems([textObject('shape', { fill: 'mint', stroke: 'ink' }, 'Start')]);

  expect(item).toMatchObject({ fill: 'note-mint', stroke: 'ink', ink: 'note-meta' });
});

it('PER-06 AK2: with a shape without a fill should use the ink that follows the scheme', () => {
  const [item] = previewItems([textObject('shape', { fill: 'none', stroke: 'brick' }, 'Start')]);

  expect(item).toMatchObject({ fill: 'none', stroke: 'line-brick', ink: 'ink-soft' });
});

it('BRD-01 AK2: with a connector should draw a line between its objects', () => {
  const [from, to] = [
    boardObject('shape', { x: 0, y: 0, width: 100, height: 100 }, { id: 'from' }),
    boardObject('shape', { x: 300, y: 0, width: 100, height: 100 }, { id: 'to' }),
  ];
  const end = (object: string) => ({ object, anchor: null, x: 0, y: 0 });
  const connector = boardObject('connector', { start: end('from'), end: end('to') });

  const item = previewItems([from, to, connector])[2];

  expect(item?.line).toBe('M100 50L300 50');
  expect(item?.stroke).toBe('ink');
});

it('BRD-01 AK2: with a table should show at least its area', () => {
  const [item] = previewItems([boardObject('table')]);

  expect(item?.fill).toBe('surface');
  expect(item?.line).toBeNull();
});

it.each([
  ['pen', 'ink', 'ink'],
  ['pen', 'brick', 'line-brick'],
  ['marker', 'yellow', 'marker-yellow'],
] as const)(
  'BRD-01 AK2: with a line of the %s in %s should draw it where it lies',
  (tool, color, stroke) => {
    const corner = { x: 100, y: 50 };
    const points = [corner, { x: 140, y: 80 }].map((point) => ({ ...point, pressure: 1 }));
    const drawn = boardObject('stroke', {
      ...corner,
      tool,
      color,
      points: encodeStroke(points, corner),
    });

    const [item] = previewItems([{ ...drawn, texts: {} } as BoardObject]);

    expect(item).toMatchObject({ line: 'M100 50L140 80', stroke, fill: 'none' });
  },
);

it.each([
  ['none', 'none'],
  ['mint', 'note-mint'],
] as const)(
  'BRD-01 AK2: with a frame with the fill %s should show its area as %s',
  (fill, expected) => {
    const [item] = previewItems([boardObject('frame', { fill })]);

    expect(item).toMatchObject({ fill: expected, stroke: 'frame-line' });
  },
);

it('BRD-01 AK2: with a shape without an outline should draw none', () => {
  const [item] = previewItems([textObject('shape', { stroke: 'none' }, 'Start')]);

  expect(item?.stroke).toBe('none');
});
