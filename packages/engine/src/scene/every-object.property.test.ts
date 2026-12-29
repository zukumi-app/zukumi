import {
  acceptsField,
  encodeStroke,
  inkColors,
  kinds,
  markerColors,
  objectKinds,
  paperColors,
  shapeVariants,
  type ObjectKind,
} from '@zukumi/model';
import * as fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import { encodeGroup } from '../render/encode.ts';
import { InstanceList } from '../render/instances.ts';
import { createPalette } from '../render/palette.ts';
import { richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Scene } from './scene.ts';

const seed = 20_261_226;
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
  ...['straight', 'curved', 'elbow', 'arrow', 'triangle', 'dot', 'level', 'along'],
  ...['compact', 'regular'],
  ...['solid', 'dashed', 'dotted', 'start', 'center', 'end', 'top', 'middle', 'bottom'],
  ...[strokeTo(0, 0), strokeTo(3, 0), strokeTo(2_000, 9_000)],
];
const ends = numbers.flatMap((x) => [
  { object: null, anchor: null, x, y: -x },
  { object: ids[1], anchor: null, x, y: x },
  { object: ids[1], anchor: { x: 0, y: 1 }, x, y: x },
]);
const parts = numbers.flatMap((size) => [
  { at: 0.3, offset: size },
  { rank: 'V00000', size },
  { rank: 'V00001', width: size },
  { rank: 'V00002', height: size },
  { x: 0, y: 0, width: size, height: 1 },
  { width: size, height: 4 },
]);
const values: readonly unknown[] = [
  ...[null, true, false],
  ...[numbers, words, ids, inkColors, markerColors, paperColors, shapeVariants, ends, parts].flat(),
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

it.each(objectKinds)(
  'ZFL-15 AK3: with any %s that may be saved should draw it and what is beside it',
  async (kind) => {
    await fc.assert(
      fc.property(propsOf(kind), propsOf('shape'), text, (props, beside, content) => {
        const [first = '', second = ''] = ids;
        const onError = vi.fn<(...given: unknown[]) => void>();
        const scene = new Scene(onError);
        scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
        const object = testObject(first, kind, props, content);
        const fields = Object.keys(kinds[kind].collections).includes('rows')
          ? ids.flatMap((row) => ids.map((column) => `cell/${row}/${column}`))
          : ids.map((id) => `${kind === 'connector' ? 'caption' : 'title'}/${id}`);
        const texts = Object.fromEntries(
          fields
            .filter((field) => acceptsField(object, field))
            .map((field) => [field, { generation: first, content: richText(content), state: '' }]),
        );
        scene.load(
          new TestDocument(
            { ...object, texts: { ...object.texts, ...texts } },
            testObject(second, 'shape', beside, content),
          ),
        );

        for (const entry of scene.layers) scene.layOut(entry);
        const groups = scene.layers.flatMap((entry) => [
          scene.groupOf(entry),
          scene.expandedGroupOf(entry),
        ]);
        const list = new InstanceList();
        for (const group of groups) {
          encodeGroup(group, list, {
            palette,
            origin: { x: 0, y: 0 },
            tilesOf: () => [],
            tolerance: 0.25,
          });
        }

        expect(onError).not.toHaveBeenCalled();
        expect(groups).toHaveLength(4);
      }),
      { seed, numRuns: 200 },
    );
  },
);
