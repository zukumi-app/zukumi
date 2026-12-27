import { objectKinds, type BoardObject, type ObjectKind } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { nothingLaidOut, richText, testMeasure, testObject } from '../test-support.ts';
import { layoutText, plainParagraph } from '../text/index.ts';
import type { DrawItem, LaidOutText } from './draw-item.ts';
import { viewOf } from './index.ts';
import type { DrawContext, Way } from './kind-view.ts';

/** A connector over the board, only looked at by connectors. */
const way: Way = [
  ['M', 0, 0],
  ['L', 200, 100],
];

function contextFor(object: BoardObject, text: string, expanded = false): DrawContext {
  const paragraphs = richText(text).content.map(({ content }) => content?.[0]?.text ?? '');
  const place = viewOf(object).textBox(object, 'text', way, nothingLaidOut);
  const laidOut: LaidOutText = {
    paragraphs,
    boxWidth: place.width,
    layout: layoutText(paragraphs.map(plainParagraph), place, testMeasure, () => []),
  };
  return { text: () => laidOut, expanded, way, sizeOf: nothingLaidOut, height: 0 };
}

function draw(object: BoardObject, text = '', expanded = false): DrawItem[] {
  const context =
    object.texts.text === undefined
      ? { text: () => null, expanded, way, sizeOf: nothingLaidOut, height: 0 }
      : contextFor(object, text, expanded);
  return viewOf(object).draw(object, context);
}

function note(props: Parameters<typeof testObject<'note'>>[2] = {}): BoardObject {
  return testObject('a', 'note', props);
}

const longText = 'Holz '.repeat(200);

describe('every kind', () => {
  it.each(objectKinds)('with a %s should draw something', (kind: ObjectKind) => {
    expect(draw(testObject('a', kind), 'Hallo').length).toBeGreaterThan(0);
  });
});

describe('note', () => {
  it('NOT-04 AK2: with another scale should keep lines and font size and scale only the picture', () => {
    const [small, large] = [note({ scale: 0.7 }), note({ scale: 3 })].map(
      (object) => draw(object, 'Bitte die Kasse am Freitag schließen')[1],
    );

    expect(small).toMatchObject({ type: 'text', scale: 0.7 });
    expect(large).toMatchObject({ type: 'text', scale: 3 });
    expect(small?.type === 'text' && small.text.layout).toEqual(
      large?.type === 'text' && large.text.layout,
    );
  });

  it('NOT-04 AK6: with more text than fits should cut it and show a sign', () => {
    const items = draw(note(), longText);

    const text = items.find((item) => item.type === 'text');
    const signs = items.filter(({ type }) => type === 'path');
    const { lines = [], lineHeight = 0 } = text?.text.layout ?? {};
    expect(lines.length * lineHeight).toBeLessThanOrEqual(160);
    expect(signs).toHaveLength(3);
  });

  it('NOT-04 AK6: with the whole text asked for should grow until everything fits', () => {
    const [paper, text] = draw(note(), longText, true);

    const lines = text?.type === 'text' ? text.text.layout.lines.length : 0;
    expect(lines).toBeGreaterThan(10);
    expect(paper?.type === 'paper' && paper.height).toBe(16 + lines * 16 + 24);
  });

  const labelled = (...labels: string[]): BoardObject =>
    note(Object.fromEntries(labels.map((label, index) => [`labels/${String(index)}`, label])));
  const captionsOf = (object: BoardObject) =>
    viewOf(object).captions?.(object, { language: 'en', personName: () => null, count: 0 });

  it('NOT-08 AK3: with labels should leave the text exactly where it is without them', () => {
    const [plain, own] = [note(), labelled('Food')];

    const places = [plain, own].map((object) =>
      viewOf(object).textBox(object, 'text', [], nothingLaidOut),
    );

    expect(places[1]).toEqual(places[0]);
  });

  it('NOT-08 AK3: with labels should write them in the footer below the text', () => {
    const own = labelled('Food');

    const place = viewOf(own).textBox(own, 'origin', [], nothingLaidOut);

    expect(place.y).toBeGreaterThanOrEqual(176);
    expect(draw(own, 'Salad').filter(({ type }) => type === 'text')).toHaveLength(2);
  });

  it('with more than two labels should name two and count the others', () => {
    expect(captionsOf(labelled('Bread', 'Food', 'Garden', 'Music'))).toEqual({
      origin: 'Bread · Food +2',
    });
    expect(captionsOf(labelled('Food'))).toEqual({ origin: 'Food' });
    expect(captionsOf(note())).toEqual({});
  });

  it('NOT-02 AK1: with the wide format should give the text more width at the same height', () => {
    const wide = note({ format: 'wide' });

    expect(viewOf(wide).textBox(wide, 'text', [], nothingLaidOut)).toMatchObject({
      width: 308,
      height: 160,
    });
  });
});

describe('shape', () => {
  const shapeWith = (props: Parameters<typeof testObject<'shape'>>[2]): BoardObject =>
    testObject('a', 'shape', { width: 200, height: 100, ...props });

  it.each([
    { variant: 'rectangle' as const, at: { x: 10, y: 10 }, isHit: true },
    { variant: 'ellipse' as const, at: { x: 10, y: 10 }, isHit: false },
    { variant: 'diamond' as const, at: { x: 40, y: 20 }, isHit: false },
    { variant: 'diamond' as const, at: { x: 100, y: 20 }, isHit: true },
  ])('with a $variant and the point $at should hit it: $isHit', ({ variant, at, isHit }) => {
    const shape = shapeWith({ variant });

    expect(
      viewOf(shape).hit(shape, at, 0, {
        width: 0,
        height: 100,
        way: [],
        sizeOf: nothingLaidOut,
      }) !== null,
    ).toBe(isHit);
  });

  it('ZFL-04 AK4: with neither fill nor text should only be caught at its edge', () => {
    const shape = shapeWith({ fill: 'none' });

    const hits = [
      { x: 100, y: 50 },
      { x: 100, y: 3 },
    ].map((point) =>
      viewOf(shape).hit(shape, point, 6, {
        width: 0,
        height: 100,
        way: [],
        sizeOf: nothingLaidOut,
      }),
    );

    expect(hits).toEqual([null, { type: 'edge' }]);
  });

  it('OBJ-14 AK5: with a text colour should use the tone for paper or for the board', () => {
    const [onBoard, onPaper] = (['none', 'mint'] as const).map((fill) => {
      const shape = shapeWith({ fill, textColor: 'blue' });
      return viewOf(shape).textBox(shape, 'text', [], nothingLaidOut).color;
    });

    expect([onBoard, onPaper]).toEqual(['line-blue', 'note-text-blue']);
  });

  it('OBJ-14 AK5, AK6: with font size and alignment chosen should lay out the text with them', () => {
    const shape = shapeWith({ fontSize: 40, verticalAlign: 'top', align: 'end' });

    expect(viewOf(shape).textBox(shape, 'text', [], nothingLaidOut)).toMatchObject({
      attempts: [{ fontSize: 40 }],
      verticalAlign: 'top',
      align: 'end',
    });
  });

  it('PER-06 AK2: with no fill should write in ink that follows the colour scheme', () => {
    const [onBoard, onPaper] = [shapeWith({ fill: 'none' }), shapeWith({ fill: 'mint' })].map(
      (shape) => viewOf(shape).textBox(shape, 'text', [], nothingLaidOut).color,
    );

    expect([onBoard, onPaper]).toEqual(['ink', 'note-ink']);
  });
});

describe('free text', () => {
  it('OBJ-02 AK1: with a chosen width should not grow, and otherwise up to 24 em', () => {
    const [fixed, auto] = (['fixed', 'auto'] as const).map((sizing) => {
      const text = testObject('a', 'text', { sizing, fontSize: 20, width: 80 });
      return viewOf(text).textBox(text, 'text', [], nothingLaidOut).growsTo;
    });

    expect([fixed, auto]).toEqual([null, 480]);
  });
});
