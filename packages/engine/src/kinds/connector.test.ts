import {
  emptyTextField,
  type CaptionPlace,
  type ConnectorProps,
  type ObjectOf,
  type PathCommand,
} from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { loadLaterParts } from '../later/index.ts';
import { nothingLaidOut, richText, testMeasure, testObject } from '../test-support.ts';
import { distanceToRoute } from '../connectors/route.ts';
import { Scene } from '../scene/scene.ts';
import { layoutText, plainParagraph } from '../text/index.ts';
import { connectorView } from './connector.ts';
import type { DrawItem, LaidOutText } from './draw-item.ts';

await loadLaterParts();

const level: PathCommand[] = [
  ['M', 0, 0],
  ['L', 300, 0],
];
const upright: PathCommand[] = [
  ['M', 0, 0],
  ['L', 0, 300],
];

function connector(props: Partial<ConnectorProps> = {}, text = ''): ObjectOf<'connector'> {
  // The kind is known here, which the common helper cannot say.
  return testObject('c', 'connector', { endTip: 'none', ...props }, text);
}

function draw(object: ObjectOf<'connector'>, way: PathCommand[], label = ''): DrawItem[] {
  const paragraphs = richText(label).content.map(({ content }) => content?.[0]?.text ?? '');
  const place = connectorView.textBox(object, 'text', way, { sizeOf: nothingLaidOut });
  const laidOut: LaidOutText = {
    paragraphs,
    boxWidth: place.width,
    layout: layoutText(paragraphs.map(plainParagraph), place, testMeasure, () => []),
  };
  return connectorView.draw(object, {
    way,
    text: () => laidOut,
    expanded: false,
    sizeOf: nothingLaidOut,
    height: 0,
  });
}

function pathsOf(items: DrawItem[]): Extract<DrawItem, { type: 'path' }>[] {
  return items.filter((item) => item.type === 'path');
}

function hits(object: ObjectOf<'connector'>, way: PathCommand[], x: number, y: number): boolean {
  return (
    connectorView.hit(object, { x, y }, 6, { width: 0, height: 0, way, sizeOf: nothingLaidOut }) !==
    null
  );
}

describe('line', () => {
  it('OBJ-04 AK5: with colour, width and style should draw them along the way', () => {
    const object = connector({ color: 'brick', strokeWidth: 4, strokeStyle: 'dashed' });

    expect(draw(object, level)).toEqual([
      {
        type: 'path',
        path: level,
        fill: null,
        stroke: { color: 'line-brick', width: 4, style: 'dashed' },
      },
    ]);
  });

  it('OBJ-04 AK5: with a double line and an arrow should end both lines at the sides of the tip', () => {
    const object = connector({ strokeWidth: 2, strokeStyle: 'double', endTip: 'arrow' });

    const [left, right, tip] = pathsOf(draw(object, level));

    const ends = [left, right].map((line) => line?.path.at(-1));
    expect(ends).toEqual([
      ['L', expect.closeTo(294.6, 1), -2],
      ['L', expect.closeTo(294.6, 1), 2],
    ]);
    // Its point lies in the middle between them.
    expect(tip?.path[1]).toEqual(['L', 299, 0]);
  });

  it('OBJ-04 AK5: with a double line should be caught at both of its lines', () => {
    const object = connector({ strokeWidth: 4, strokeStyle: 'double' });

    expect([-11, 11, 13].map((y) => hits(object, level, 150, y))).toEqual([true, true, false]);
  });

  it('with both ends at the same place should draw nothing', () => {
    const point: PathCommand[] = [
      ['M', 5, 5],
      ['L', 5, 5],
    ];

    expect(draw(connector({ endTip: 'arrow' }), point)).toEqual([]);
  });
});

describe('tips', () => {
  it('OBJ-04 AK5: with an arrow should open it backwards from the end', () => {
    const [, tip] = pathsOf(draw(connector({ endTip: 'arrow', strokeWidth: 2 }), level));

    expect(tip).toMatchObject({ fill: null, stroke: { style: 'solid', width: 2 } });
    expect(tip?.path.map(([, x]) => x)).toEqual([288, 299, 288]);
  });

  it('OBJ-04 AK5: with a triangle should end the line behind its point', () => {
    const [line, tip] = pathsOf(draw(connector({ endTip: 'triangle', strokeWidth: 4 }), level));

    expect(line?.path.at(-1)?.[1]).toBeCloseTo(285.6);
    expect(tip).toMatchObject({ fill: 'ink', stroke: null });
    expect(tip?.path[1]).toEqual(['L', 300, 0]);
  });

  it('OBJ-04 AK5: with a dot at the start should touch the object with its edge', () => {
    const [, dot] = pathsOf(draw(connector({ startTip: 'dot', strokeWidth: 2 }), level));

    const xs = (dot?.path ?? []).flatMap((command) =>
      command[0] === 'Z' ? [] : [Number(command.at(-2))],
    );
    expect(Math.min(...xs)).toBeCloseTo(0);
    expect(Math.max(...xs)).toBeCloseTo(8.4);
  });

  it('OBJ-04 AK5: with tips at both ends of a short way should make both smaller', () => {
    const short: PathCommand[] = [
      ['M', 0, 0],
      ['L', 10, 0],
    ];

    const items = pathsOf(draw(connector({ startTip: 'triangle', endTip: 'triangle' }), short));

    expect(items.slice(-2).map(({ path }) => path[0]?.[1])).toEqual([5, 5]);
  });

  it('OBJ-04 AK5: with a curve should point along its last part', () => {
    const curve: PathCommand[] = [
      ['M', 0, 0],
      ['C', 100, 0, 100, 200, 200, 200],
    ];

    const tip = pathsOf(draw(connector({ endTip: 'triangle' }), curve)).at(-1);

    const [x1 = NaN, y1 = NaN, , , x3 = NaN, y3 = NaN] =
      tip?.path.flatMap(([, ...numbers]) => numbers) ?? [];
    const back = { x: (x1 + x3) / 2, y: (y1 + y3) / 2 };
    // The middle of its back lies on the curve, close to but not level with the end.
    expect(distanceToRoute(curve, back)).toBeLessThan(0.1);
    expect(back.y).toBeLessThan(200);
  });
});

it('OBJ-04 AK5: with a label should interrupt the line below it', () => {
  const items = draw(connector({ fontSize: 16 }, 'Idee'), level, 'Idee');

  // Four letters of 8 units and a gap of 4 on both sides, around the middle at 150.
  const ends = pathsOf(items).map(({ path }) => path.map(([, x]) => Math.round(Number(x))));
  expect(ends).toEqual([
    [0, 129],
    [171, 300],
  ]);
  expect(items.at(-1)).toMatchObject({ type: 'text', x: 50, y: -105 });
});

it('OBJ-04 AK5: with an upright way should interrupt it for the height of the label', () => {
  const ends = pathsOf(draw(connector({ fontSize: 16 }, 'Idee'), upright, 'Idee')).map(({ path }) =>
    path.map(([, , y]) => y),
  );

  expect(ends).toEqual([
    [0, 135],
    [165, 300],
  ]);
});

it('OBJ-04 AK5: with a label being written should already interrupt the line for it', () => {
  const written = { width: 32, height: 22 };
  const items = connectorView.draw(connector(), {
    way: level,
    text: () => null,
    expanded: false,
    sizeOf: () => written,
    height: 0,
  });

  const ends = pathsOf(items).map(({ path }) => path.map(([, x]) => Math.round(Number(x))));
  expect(ends).toEqual([
    [0, 129],
    [171, 300],
  ]);
});

it('OBJ-04 AK5: with nothing written yet should leave the line whole', () => {
  const items = connectorView.draw(connector(), {
    way: level,
    text: () => null,
    expanded: false,
    sizeOf: () => ({ width: 1, height: 22 }),
    height: 0,
  });

  expect(pathsOf(items).map(({ path }) => path)).toEqual([level]);
});

it('OBJ-04 AK5: with a label longer than the way should show the label only', () => {
  const short: PathCommand[] = [
    ['M', 0, 0],
    ['L', 20, 0],
  ];

  const items = draw(connector({}, 'Eine lange Notiz'), short, 'Eine lange Notiz');

  expect(items.map(({ type }) => type)).toEqual(['text']);
});

describe('hits', () => {
  it('ZFL-04: with a point close to the line should hit it', () => {
    expect([hits(connector(), level, 40, 6), hits(connector(), level, 40, 9)]).toEqual([
      true,
      false,
    ]);
  });

  it('ZFL-04: with a point on the label beside an upright line should hit it', () => {
    const labelled = connector({}, 'Freigabe');

    expect(hits(labelled, upright, 30, 150)).toBe(true);
    expect(hits(labelled, upright, 30, 60)).toBe(false);
  });
});

describe('several labels', () => {
  const first = '00000000-0000-4000-8000-000000000001';
  const field = `caption/${first}`;

  /** A line 300 long with "Idee" in the middle and "dann" at another place, and how it is drawn. */
  function drawWith(place: CaptionPlace, props: Partial<ConnectorProps> = {}, x = 300, y = 0) {
    const ends: Partial<ConnectorProps> = {
      route: 'straight',
      fontSize: 16,
      start: { object: null, anchor: null, x: 0, y: 0 },
      end: { object: null, anchor: null, x, y },
    };
    const object = connector({ ...ends, ...props, [`captions/${first}`]: place }, 'Idee');
    const text = { ...emptyTextField('c'), content: richText('dann') };
    const written = { ...object, texts: { ...object.texts, [field]: text } };
    const scene = new Scene(() => undefined);
    scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
    return { items: [...scene.drawingOf(written).items], written };
  }

  it('OBJ-04 AK19: with two labels on the line should interrupt it for both', () => {
    const { items } = drawWith({ at: 0.2, offset: 0 });

    const ends = pathsOf(items).map(({ path }) => path.map(([, x]) => Math.round(Number(x))));
    expect(ends).toEqual([
      [0, 39],
      [81, 129],
      [171, 300],
    ]);
  });

  it('OBJ-04 AK19: with a label beside the line should mark the point it belongs to', () => {
    const { items } = drawWith({ at: 0.2, offset: 20 }, { color: 'brick' });

    const dot = pathsOf(items).find(({ fill }) => fill !== null);
    expect(dot?.fill).toBe('line-brick');
    expect(dot?.path[0]).toEqual(['M', 60, -3]);
  });

  it('OBJ-04 AK21: with labels along an upright line should turn each around its place', () => {
    const { items } = drawWith({ at: 0.2, offset: 0 }, { textDirection: 'along' }, 0, 300);

    const turns = items.flatMap((item) => (item.type === 'text' ? item.turn : []));
    expect(turns).toEqual([-Math.PI / 2, -Math.PI / 2]);
  });

  it('OBJ-04 AK20: with a point on a label should name it, with one on the line nothing', () => {
    const { written } = drawWith({ at: 0.2, offset: 0 });
    const placement = { width: 0, height: 0, way: level, sizeOf: nothingLaidOut };

    const [onLabel, onLine] = [60, 100].map((x) =>
      connectorView.hit(written, { x, y: 4 }, 6, placement),
    );

    expect(onLabel).toEqual({ type: 'body', field });
    expect(onLine).toEqual({ type: 'body' });
  });
});
