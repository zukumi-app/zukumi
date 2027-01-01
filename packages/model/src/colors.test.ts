import { expect, it } from 'vitest';
import { applyStyle } from './style.ts';
import {
  anyInkSchema,
  anyMarkerSchema,
  anyPaperSchema,
  inkColors,
  isDarkPaper,
  markerColors,
  paperColors,
  toFreeColor,
} from './colors.ts';
import { kindDefinition } from './kinds/index.ts';
import { shapeObject, testId } from './test-support/factories.ts';

const schemas = [
  ['paper', anyPaperSchema, paperColors],
  ['ink', anyInkSchema, inkColors],
  ['marker', anyMarkerSchema, markerColors],
] as const;

it.each(schemas)('should take names of the design and mixed colours for %s', (_, schema, names) => {
  for (const color of [...names, '#1a2b3c']) expect(schema.parse(color)).toBe(color);
});

it.each(schemas)('should refuse everything else for %s', (_, schema) => {
  const wrong = [
    '',
    'rot',
    '#abc',
    '#1A2B3C',
    '#1a2b3c4d',
    '1a2b3c',
    '#1a2b3g',
    '#1a2b3c\n',
    7,
    null,
  ];
  for (const color of wrong) expect(schema.safeParse(color).success).toBe(false);
});

it.each([
  ['#1A2B3C', '#1a2b3c'],
  [' 1a2b3c ', '#1a2b3c'],
  ['#fA0', '#ffaa00'],
  ['red', null],
  ['#12345', null],
  ['', null],
])('should read %j as %j', (typed, color) => {
  expect(toFreeColor(typed)).toBe(color);
});

it('should ask for bright letters only on dark mixed paper', () => {
  expect(paperColors.filter(isDarkPaper)).toEqual([]);
  expect(isDarkPaper('#000000')).toBe(true);
  expect(isDarkPaper('#7a1f5c')).toBe(true);
  expect(isDarkPaper('#ffe14d')).toBe(false);
  expect(isDarkPaper('#ffffff')).toBe(false);
});

it.each([
  ['note', ['color']],
  ['card', ['color']],
  ['pad', ['color']],
  ['stack', ['color']],
  ['text', ['color']],
  ['connector', ['color']],
  ['mindmap_node', ['color']],
  ['stroke', ['color']],
  ['frame', ['fill', 'lineColor']],
  ['shape', ['fill', 'stroke', 'textColor']],
] as const)('should let a %s have mixed colours', (kind, names) => {
  const { changeSchema } = kindDefinition(kind);
  for (const name of names) {
    expect(changeSchema.safeParse({ [name]: '#1a2b3c' }).success).toBe(true);
    expect(changeSchema.safeParse({ [name]: '#1A2B3C' }).success).toBe(false);
  }
});

it('should hand a mixed colour on to other objects', () => {
  expect(applyStyle(shapeObject(testId(1)), { fill: '#1a2b3c', ink: '#ffffff' })).toEqual({
    fill: '#1a2b3c',
    textColor: '#ffffff',
  });
});
