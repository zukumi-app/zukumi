import { completePreferences } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { edgeFor } from './frame-looks';
import {
  fillsFor,
  hasFillAndBorder,
  isStyled,
  sharedStyle,
  steppedSizes,
  strokesFor,
  strokeWidthsFor,
  styleOperations,
  usualColors,
} from './shared-style';

const shape = boardObject('shape', { fill: 'mint', stroke: 'brick', fontSize: 18 }, { id: 'a' });
const other = boardObject('shape', { fill: 'mint', stroke: 'ink', fontSize: 18 }, { id: 'b' });
const note = boardObject('note', { color: 'mint' }, { id: 'c' });
const connector = boardObject('connector', {}, { id: 'd' });

it('OBJ-03 AK1: with shapes that differ in one part should name the values of the others', () => {
  const style = sharedStyle([shape, other]);

  expect(style).toMatchObject({ fill: 'mint', strokeWidth: 2, fontSize: 18 });
  expect(style).toHaveProperty('stroke', undefined);
});

it('OBJ-14 AK5: with a shape should also offer no fill and no border', () => {
  expect(fillsFor([shape])).toContain('none');
  expect(strokesFor([shape])).toContain('none');
  expect(styleOperations([shape], { stroke: 'none' })).toEqual([
    { op: 'set', object: 'a', props: { stroke: 'none' } },
  ]);
});

it('with several kinds should offer only what all of them have', () => {
  expect(Object.keys(sharedStyle([shape, note]))).toEqual(['fill']);
  expect(sharedStyle([])).toEqual({});
});

it('OBJ-14 AK8: with lines between shapes should still offer everything shapes have', () => {
  const style = sharedStyle([connector, shape]);

  expect(Object.keys(style)).toEqual(Object.keys(sharedStyle([shape])));
  expect(style.fill).toBe('mint');
  expect(style).toHaveProperty('stroke', undefined);
});

it('OBJ-14 AK8: with a fill for shapes and lines should leave the lines alone', () => {
  expect(styleOperations([shape, connector], { fill: 'sky' })).toEqual([
    { op: 'set', object: 'a', props: { fill: 'sky' } },
  ]);
});

it('with a fill for several kinds should change each in its own property', () => {
  expect(styleOperations([shape, note], { fill: 'sky' })).toEqual([
    { op: 'set', object: 'a', props: { fill: 'sky' } },
    { op: 'set', object: 'c', props: { color: 'sky' } },
  ]);
});

it('with objects that already look like this should leave them out', () => {
  expect(styleOperations([shape, other], { stroke: 'ink' })).toEqual([
    { op: 'set', object: 'a', props: { stroke: 'ink' } },
  ]);
});

it('with paper or lines among the objects should not offer to take their colour away', () => {
  expect(fillsFor([shape])).toContain('none');
  expect(fillsFor([shape, note])).not.toContain('none');
  expect(strokesFor([shape, connector])).not.toContain('none');
});

it.each(['card', 'stack', 'pad'] as const)(
  'OBJ-09: with a %s should always offer it a colour',
  (kind) => {
    expect(fillsFor([boardObject(kind)])).not.toContain('none');
  },
);

it.each(['mindmap_node', 'stroke'] as const)(
  'OBJ-11: with a %s should always offer it a line',
  (kind) => {
    expect(strokesFor([boardObject(kind)])).not.toContain('none');
  },
);

const pen = boardObject('stroke', { tool: 'pen', width: 8 }, { id: 'g' });
const marker = boardObject('stroke', { tool: 'marker', color: 'yellow', width: 16 }, { id: 'h' });

it('OBJ-06: with a marker should offer its own colour and width, and change them', () => {
  expect(sharedStyle([marker])).toEqual({ marker: 'yellow', markerWidth: 16 });
  expect(styleOperations([marker], { marker: 'blue' })).toEqual([
    { op: 'set', object: 'h', props: { color: 'blue' } },
  ]);
  expect(styleOperations([marker], { markerWidth: 24 })).toEqual([
    { op: 'set', object: 'h', props: { width: 24 } },
  ]);
});

it('OBJ-06: with a pen and a marker should offer nothing that suits only one of them', () => {
  expect(sharedStyle([pen, marker])).toEqual({});
});

it('OBJ-06: with drawn lines should offer the widths of the pen, including the present one', () => {
  expect(strokeWidthsFor([pen])).toContain(8);
  expect(strokeWidthsFor([pen, shape])).toEqual(strokeWidthsFor([shape]));
});

it.each([
  ['shape', true],
  ['frame', true],
  ['card', false],
  ['stack', false],
  ['pad', false],
  ['mindmap_node', false],
  ['stroke', false],
] as const)('with a %s should tell filling and border apart: %s', (kind, expected) => {
  expect(hasFillAndBorder([boardObject(kind)])).toBe(expected);
});

const plain = boardObject('frame', {}, { id: 'e' });
const torn = boardObject('frame', { ...edgeFor('torn', 'all'), lineColor: 'blue' }, { id: 'f' });

it('OBJ-05: with frames alone should offer their usual line, and never none', () => {
  expect(strokesFor([plain, torn])).toContain('usual');
  expect(strokesFor([plain, shape])).not.toContain('usual');
  expect(strokesFor([plain])).not.toContain('none');
});

it('OBJ-05: with an edge chosen should give it to all sides of every frame that differs', () => {
  expect(styleOperations([plain, torn], edgeFor('torn', 'all'))).toEqual([
    { op: 'set', object: 'e', props: edgeFor('torn', 'all') },
  ]);
});

it('OBJ-05: with the usual line of a frame copied to a shape should leave the shape alone', () => {
  expect(styleOperations([shape], { stroke: 'usual' })).toEqual([]);
});

it('with colours changed should still know those of new objects', () => {
  expect(usualColors([shape])).toEqual({ fill: 'white', stroke: 'ink' });
  expect(usualColors([shape, note]).fill).toBeUndefined();
});

it('PER-03 AK3: with a value nobody has chosen should not count it as in use', () => {
  expect(isStyled([boardObject('shape', {}), boardObject('note', {})], 'opacity')).toBe(false);
  expect(isStyled([boardObject('shape', { opacity: 0.5 })], 'opacity')).toBe(true);
  expect(
    isStyled([boardObject('shape', {}), boardObject('shape', { align: 'end' })], 'align'),
  ).toBe(true);
});

it('PER-03 AK3: with a marker should compare with a new marker and not with a pen', () => {
  const width = completePreferences().toolDefaults.stroke.marker.width;

  expect(isStyled([boardObject('stroke', { tool: 'marker', width })], 'markerWidth')).toBe(false);
  expect(isStyled([boardObject('stroke', { tool: 'marker', width: 1 })], 'markerWidth')).toBe(true);
});

it('with texts of several sizes should take each to its next one, up to the last', () => {
  const large = boardObject('shape', { fontSize: 96 }, { id: 'g' });
  const small = boardObject('shape', { fontSize: 14 }, { id: 'h' });

  expect(steppedSizes([shape, small, large, connector], 1)).toMatchObject([
    { object: 'a', props: { fontSize: 20 } },
    { object: 'h', props: { fontSize: 16 } },
  ]);
});
