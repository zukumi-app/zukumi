import {
  acceptsField,
  encodeStroke,
  inkColors,
  kinds,
  markerColors,
  objectKinds,
  paperColors,
  shapeVariants,
  strokeStyles,
  type BoardObject,
  type ObjectKind,
} from '@zukumi/model';
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import type { DrawGroup } from '../kinds/draw-item.ts';
import { encodeGroup } from '../render/encode.ts';
import { InstanceList } from '../render/instances.ts';
import { createPalette } from '../render/palette.ts';
import { looseObject, richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Scene } from './scene.ts';

const seed = 20_261_226;
/**
 * Each kind is tried in rounds with values of their own, so that no case takes long: 200 times as it
 * is and 200 times expanded.
 */
const cases = Array.from({ length: 40 }, (_, index) => ({
  round: index + 1,
  state: index % 2 === 0 ? 'as it is' : 'expanded',
}));
const runsPerRound = 10;
const ids = [1, 2, 3].map((number) => `00000000-0000-4000-8000-00000000000${String(number)}`);
const palette = createPalette('light');

const strokeTo = (x: number, y: number): string =>
  encodeStroke(
    [
      { x: 0, y: 0, pressure: 0 },
      { x, y, pressure: 1 },
    ],
    { x: 0, y: 0 },
  );
const lengths = [0.3, 1, 8, 16, 100, 400, 2_000, 100_000];
const numbers = [...lengths, 0, 0.5, 4, 20, 90, 359.9, 10_000_000, -10_000_000];
const words = [
  ...['', 'x', 'V00000', 'zzzzzz', '0000-01-01', '9999-12-31', 'thumbs_up', 'pen', 'marker'],
  ...['https://a:99999', 'https://1.2.3.4.5', 'https://[::1::]', 'mailto:team@example.com'],
  ...['rows', 'columns', 'left', 'right', 'open', 'closed', 'wide', 'fixed', 'auto', 'none'],
  ...['straight', 'curved', 'elbow', 'arrow', 'triangle', 'dot', 'level', 'along', 'across'],
  ...['compact', 'regular', 'plain', 'text', 'markdown'],
  ...['square', 'slight', 'round', 'rounder', 'usual', 'smooth', 'wavy', 'torn', 'zigzag', 'all'],
  ...strokeStyles,
  ...['start', 'center', 'end', 'top', 'middle', 'bottom'],
  ...[strokeTo(0, 0), strokeTo(3, 0), strokeTo(2_000, 9_000)],
];
const ends = numbers.flatMap((x) => [
  { object: null, anchor: null, x, y: -x },
  { object: ids[1], anchor: null, x, y: x },
  { object: ids[1], anchor: { x: 0, y: 1 }, x, y: x },
]);
const parts = numbers.flatMap((size) => [
  { at: 0.3, offset: size },
  { at: 0.3, offset: 0, textDirection: 'along', fontSize: size, ownLook: true },
  { rank: 'V00000', size },
  { rank: 'V00001', width: size },
  { rank: 'V00002', height: size },
  { x: 0, y: 0, width: size, height: 1 },
  { width: size, height: 4 },
]);
const linePoints = numbers.flatMap((x) => [
  [{ at: 0.3, x, y: 0 }],
  [
    { at: 0, x: 0, y: x },
    { at: 1, x, y: x },
  ],
]);
const values: readonly unknown[] = [
  ...[null, true, false],
  ...[numbers, words, ids, inkColors, markerColors, paperColors, shapeVariants, ends, parts].flat(),
  ...linePoints,
];

/**
 * Every value of the list that may be saved under the name, tried on an object of the kind. The server
 * lets no object refer to itself.
 */
function valuesFor(kind: ObjectKind, name: string): unknown[] {
  const usual = { x: 0, y: 0, order: 'V00000', ...kinds[kind].defaults() };
  return values.filter(
    (value) =>
      !(name === 'branch' && value === ids[0]) &&
      kinds[kind].storedSchema.safeParse({ ...usual, [name]: value }).success,
  );
}

function propsOf(kind: ObjectKind): fc.Arbitrary<Record<string, unknown>> {
  const own = Object.keys(kinds[kind].defaults()).filter((name) => name !== 'groups');
  const entries = Object.keys(kinds[kind].collections).flatMap((collection) =>
    ids.map((id) => `${collection}/${id}`),
  );
  const names = ['x', 'y', ...own, ...entries].filter((name) => name !== 'parent');
  return fc.record(
    Object.fromEntries(names.map((name) => [name, fc.constantFrom(...valuesFor(kind, name))])),
    { requiredKeys: [] },
  );
}

const text = fc.constantFrom('', 'Bread', 'Bread and butter '.repeat(40), 'שלום', '👩‍🌾\n\nx');

function textsOf(object: BoardObject, content: string): BoardObject['texts'] {
  const { kind } = object;
  const fields = Object.keys(kinds[kind].collections).includes('rows')
    ? ids.flatMap((row) => ids.map((column) => `cell/${row}/${column}`))
    : ids.map((id) => `${kind === 'connector' ? 'caption' : 'title'}/${id}`);
  const texts: BoardObject['texts'] = Object.fromEntries(
    fields
      .filter((field) => acceptsField(object, field))
      .map((field) => [field, { generation: object.id, content: richText(content), state: '' }]),
  );
  return { ...object.texts, ...texts };
}

/** Draws an object and a shape beside it, as they are or grown to their whole text. */
function draw(
  object: BoardObject,
  beside: BoardObject,
  isExpanded: boolean,
  onError: (...given: unknown[]) => void,
): DrawGroup[] {
  const scene = new Scene(onError);
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(new TestDocument(object, beside));
  for (const entry of scene.layers) scene.layOut(entry);
  const usual = scene.layers.map((entry) => scene.groupOf(entry));
  const expanded = scene.layers.map((entry) => scene.expandedGroupOf(entry));
  const groups = isExpanded ? expanded : usual;
  const list = new InstanceList();
  const context = { palette, origin: { x: 0, y: 0 }, tilesOf: () => [], tolerance: 0.25 };
  for (const group of groups) encodeGroup(group, list, context);
  return groups;
}

const anyShape = propsOf('shape');

describe.each(objectKinds)('with any %s that may be saved', (kind) => {
  const anyProps = propsOf(kind);

  it.each(cases)(
    'ZFL-15 AK3: should draw it and what is beside it $state, round $round',
    async ({ state, round }) => {
      await fc.assert(
        fc.property(anyProps, anyShape, text, (props, beside, content) => {
          const [first = '', second = ''] = ids;
          const onError = vi.fn<(...given: unknown[]) => void>();
          const object = testObject(first, kind, props, content);

          const groups = draw(
            { ...object, texts: textsOf(object, content) },
            looseObject(second, 'shape', beside, content),
            state === 'expanded',
            onError,
          );

          expect(onError).not.toHaveBeenCalled();
          expect(groups).toHaveLength(2);
        }),
        { seed: seed + round, numRuns: runsPerRound },
      );
    },
  );
});
