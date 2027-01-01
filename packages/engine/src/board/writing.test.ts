import type { BoardObject } from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import type { TextFrame } from '../contract.ts';
import { transformed } from '../geometry.ts';
import { createPalette } from '../render/palette.ts';
import { Scene } from '../scene/scene.ts';
import { plainParagraph } from '../text/index.ts';
import { richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Writing } from './writing.ts';

const handlers = { onStart: () => undefined, onEnd: () => undefined };

function sceneWith(object: BoardObject): Scene {
  const scene = new Scene(() => undefined);
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(new TestDocument(object));
  return scene;
}

function writingIn(
  scene: Scene,
  content = richText('Hallo'),
  offset = { x: 0, y: 0 },
  options: ConstructorParameters<typeof Writing>[3] = handlers,
): Writing {
  const surroundings = () => ({
    view: { scale: 2, origin: { x: 100, y: 50 }, width: 800, height: 600, pixelRatio: 1 },
    palette: createPalette('light'),
    language: 'de' as const,
    offsetOf: () => offset,
  });
  return new Writing({ object: 'a', field: 'text', content }, scene, surroundings, options);
}

function frameOf(object: BoardObject, offset = { x: 0, y: 0 }): TextFrame {
  return writingIn(sceneWith(object), richText('Hallo'), offset).frame;
}

it.each([
  ['a wide note made square', 'note', { format: 'wide' }, { format: 'normal' }],
  ['a square note made wide', 'note', { format: 'normal' }, { format: 'wide' }],
  ['a narrower shape', 'shape', { width: 300 }, { width: 160 }],
  ['a narrower card', 'card', { width: 300 }, { width: 200 }],
  ['a narrower text', 'text', { sizing: 'fixed', width: 300 }, { sizing: 'fixed', width: 160 }],
] as const)('NOT-02 AK1: with %s should tell its new lines', (...[, kind, before, after]) => {
  const content = richText('Ladder is back, garden is open');
  const scene = sceneWith(testObject('a', kind, before));
  const writing = writingIn(scene, content);
  const { width } = writing.frame;
  const onFrame = vi.fn<(...given: unknown[]) => void>();
  writing.onFrame(onFrame);
  const resized = testObject('a', kind, after);

  scene.override('a', resized);
  writing.follow();

  const { frame } = writingIn(sceneWith(resized), content);
  expect(frame.width).not.toBe(width);
  expect(onFrame).toHaveBeenCalledExactlyOnceWith(frame);
});

it('NOT-04 AK1: with more written into a note should make its letters smaller, but not the note', () => {
  const scene = sceneWith(testObject('a', 'note', {}));
  const writing = writingIn(scene, richText('Holz'));
  const size = () => scene.get('a')?.rect;
  const [before, sizeBefore] = [writing.frame, size()];

  const after = writing.setContent(richText('Holz und Nägel '.repeat(12)));

  expect(after.fontSize).toBeLessThan(before.fontSize);
  expect([after.width, after.height]).toEqual([before.width, before.height]);
  expect(size()).toEqual(sizeBefore);
});

it('with a field that only waits should count as writing from the first character on', () => {
  const scene = new Scene(() => undefined);
  const surroundings = () => {
    throw new Error('unreachable');
  };
  const onStart = vi.fn<(...given: unknown[]) => void>();
  const place = { object: 'a', field: 'text', content: richText('') };
  const writing = new Writing(place, scene, surroundings, {
    ...handlers,
    onStart,
    isWaiting: true,
  });
  expect(writing.isWaiting).toBe(true);

  writing.start();
  writing.start();

  expect(writing.isWaiting).toBe(false);
  expect(onStart).toHaveBeenCalledTimes(1);
});

it('with a field that waits over the result of a text should show nothing before somebody types', () => {
  const scene = sceneWith(testObject('a', 'text', { readAs: 'markdown' }));
  const parts = [{ type: 'words', level: 1, paragraphs: [plainParagraph('Party')] }] as const;
  scene.setCaptionTools({ language: 'en', personName: () => null, readingOf: () => ({ parts }) });
  const options = { ...handlers, isWaiting: true };
  const writing = writingIn(scene, richText('# Party'), { x: 0, y: 0 }, options);
  const before = writing.frame;

  writing.start();
  writing.follow();

  const palette = createPalette('light');
  expect([before.color, before.inks.brick]).toEqual(['transparent', 'transparent']);
  expect(writing.frame.color).toBe(palette.css('ink'));
  expect(writing.frame.inks.brick).not.toBe('transparent');
});
it.each(['plain', 'markdown', 'code'] as const)(
  'with a text read as %s should tell the field whether it is a program',
  (readAs) => {
    expect(frameOf(testObject('a', 'text', { readAs })).isCode).toBe(readAs === 'code');
  },
);

it('OBJ-01 AK1: with a note should lie exactly over its text', () => {
  const { matrix, width, height } = frameOf(testObject('a', 'note', { x: 10, y: 20, scale: 1.5 }));

  // Zoom times scale, and the padding of the note grows with both.
  expect(matrix).toEqual([3, 0, 0, 3, 100 + 2 * (10 + 24), 50 + 2 * (20 + 24)]);
  expect([width, height]).toEqual([168, 160]);
});

it('OBJ-01 AK3: with a note should offer colours that are readable on paper', () => {
  const palette = createPalette('light');

  const { inks } = frameOf(testObject('a', 'note', {}));

  expect(inks.brick).toBe(palette.css('note-text-brick'));
  expect(inks.ink).toBe(palette.css('note-ink'));
});

it('with an object being dragged should follow it', () => {
  const [still, dragged] = [
    { x: 0, y: 0 },
    { x: 5, y: -5 },
  ].map((offset) => frameOf(testObject('a', 'note'), offset).matrix);

  expect([dragged?.[4], dragged?.[5]]).toEqual([(still?.[4] ?? 0) + 10, (still?.[5] ?? 0) - 10]);
});

it('ZFL-06: with a turned shape should turn around the same middle', () => {
  const shape = { width: 200, height: 100 };
  const [upright, turned] = [0, 90].map((rotation) =>
    frameOf(testObject('a', 'shape', { ...shape, rotation })),
  );

  const middles = [upright, turned].map((frame) =>
    frame === undefined
      ? null
      : transformed(frame.matrix, { x: frame.width / 2, y: frame.height / 2 }),
  );
  expect(middles[1]?.x).toBeCloseTo(middles[0]?.x ?? NaN, 9);
  expect(middles[1]?.y).toBeCloseTo(middles[0]?.y ?? NaN, 9);
  expect(turned?.matrix.slice(0, 2)).toEqual([expect.closeTo(0, 9), expect.closeTo(2, 9)]);
});

it('BRD-03 AK1: with the font still on its way should say that the place of the text is not known yet', () => {
  const scene = new Scene(() => undefined);
  scene.load(new TestDocument(testObject('a', 'note', {})));
  const writing = writingIn(scene);
  const before = writing.isPlaced;

  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  writing.follow();

  expect([before, writing.isPlaced]).toEqual([false, true]);
});
