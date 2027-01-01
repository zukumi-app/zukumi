import { expect, it } from 'vitest';
import { creatableKinds } from './kinds/index.ts';
import { isAllowedChange } from './known-names.ts';
import { applyStyle, styleOf } from './style.ts';
import { noteObject, objectOf, shapeObject, testId } from './test-support/factories.ts';

const [from, to] = [testId(1), testId(2)];

it('ZFL-08 AK4: with a style from one shape to another should copy colours, border and text look', () => {
  const look = {
    fill: 'mint',
    stroke: 'brick',
    strokeWidth: 4,
    strokeStyle: 'dashed',
    opacity: 0.5,
    fontSize: 30,
    textColor: 'blue',
    align: 'end',
    verticalAlign: 'top',
  } as const;

  const props = applyStyle(shapeObject(to), styleOf(shapeObject(from, { ...look, width: 500 })));

  expect(props).toEqual(look);
});

it.each(creatableKinds)(
  'ZFL-08 AK4: with the style of the kind %s should hand over neither text nor measures nor place',
  (kind) => {
    const look = ['fill', 'stroke', 'strokeWidth', 'strokeStyle', 'opacity'];
    const writing = ['ink', 'fontSize', 'align', 'verticalAlign'];
    const outline = ['corners', 'cornersAt', 'edgeTop', 'edgeRight', 'edgeBottom', 'edgeLeft'];

    const parts = Object.keys(styleOf(objectOf(kind, from)));

    expect(parts.filter((part) => ![...look, ...writing, ...outline].includes(part))).toEqual([]);
  },
);

it('ZFL-08 AK4: with a style from a note to a shape should take the paper as fill', () => {
  expect(applyStyle(shapeObject(to), styleOf(noteObject(from, { color: 'sky' })))).toEqual({
    fill: 'sky',
  });
});

it('ZFL-08 AK4: with a shape without fill should leave the paper of a note alone', () => {
  expect(applyStyle(noteObject(to), styleOf(shapeObject(from, { fill: 'none' })))).toEqual({});
});

it.each([
  ['growing', 'auto', { fontSize: 40, width: 200 }],
  ['fixed', 'fixed', { fontSize: 40 }],
] as const)(
  'OBJ-02: with larger letters for a %s text should keep its lines or its width',
  (_name, sizing, props) => {
    const text = objectOf('text', to, { sizing, width: 120, fontSize: 24 });

    expect(applyStyle(text, { fontSize: 40 })).toEqual(props);
  },
);

it('ZFL-08 AK4: with a yellow marker should not make a border yellow', () => {
  const marker = objectOf('stroke', from, { tool: 'marker', color: 'yellow', width: 16 });

  expect(applyStyle(shapeObject(to), styleOf(marker))).toEqual({});
});

it('ZFL-08 AK4: with the style of a pen should leave a marker as it is', () => {
  const pen = objectOf('stroke', from, { tool: 'pen', color: 'green', width: 8 });
  const marker = objectOf('stroke', to, { tool: 'marker', color: 'yellow', width: 16 });

  expect(applyStyle(marker, styleOf(pen))).toEqual({});
});

it('ZFL-08 AK4: with the style of a marker should give another one its colour and width', () => {
  const blue = objectOf('stroke', from, { tool: 'marker', color: 'blue', width: 24 });
  const marker = objectOf('stroke', to, { tool: 'marker', color: 'yellow', width: 16 });

  expect(applyStyle(marker, styleOf(blue))).toEqual({ color: 'blue', width: 24 });
});

it.each(creatableKinds)(
  'ZFL-08 AK4: with the own style of the kind %s should be an allowed change',
  (kind) => {
    const object = objectOf(kind, from);

    expect(isAllowedChange(object, applyStyle(object, styleOf(object)))).toBe(true);
  },
);
