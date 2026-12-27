import { describe, expect, it, vi } from 'vitest';
import type { TextFrame } from '../contract.ts';
import { createPalette } from '../render/palette.ts';
import { Scene } from '../scene/scene.ts';
import { richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Writing } from './writing.ts';

function setUp({ hasFont = true } = {}) {
  const scene = new Scene(() => undefined);
  if (hasFont) scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(new TestDocument(testObject('a', 'text', { width: 400, sizing: 'fixed' })));
  let offset = { x: 0, y: 0 };
  const surroundings = () => ({
    view: { scale: 1, origin: { x: 0, y: 0 }, width: 800, height: 600, pixelRatio: 1 },
    palette: createPalette('light'),
    language: 'en' as const,
    offsetOf: () => offset,
  });
  const onEnd = vi.fn();
  const place = { object: 'a', field: 'text', content: richText('One') };
  const writing = new Writing(place, scene, surroundings, { onStart: () => undefined, onEnd });
  const listener = vi.fn<(frame: TextFrame) => void>();
  return {
    scene,
    writing,
    listener,
    onEnd,
    moveObject: (x: number, y: number): void => {
      offset = { x, y };
    },
  };
}

describe('frames of a writing field', () => {
  it('OBJ-01 AK1: with another line written should have room for both', () => {
    const { writing } = setUp();
    const before = writing.frame;

    const after = writing.setContent(richText('One\nTwo'));

    expect([before.lines.length, after.lines.length]).toEqual([1, 2]);
    expect(after.height).toBe(before.height * 2);
    expect(writing.frame).toBe(after);
  });

  it('OBJ-01 AK1: with the object moved should tell the field its new place', () => {
    const { writing, listener, moveObject } = setUp();
    const { matrix } = writing.frame;
    writing.onFrame(listener);
    moveObject(30, -10);

    writing.follow();

    const [frame] = listener.mock.calls[0] ?? [];
    expect(frame?.matrix.slice(4)).toEqual([matrix[4] + 30, matrix[5] - 10]);
  });

  it('OBJ-04 AK21: with a text along a connector should turn the field with it', () => {
    const scene = new Scene(() => undefined);
    scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
    const free = (y: number) => ({ object: null, anchor: null, x: 100, y });
    const ends = { route: 'straight', start: free(400), end: free(0) } as const;
    scene.load(new TestDocument(testObject('c', 'connector', { ...ends, textDirection: 'along' })));
    const view = { scale: 2, origin: { x: 0, y: 0 }, width: 800, height: 600, pixelRatio: 1 };
    const place = { object: 'c', field: 'text', content: richText('One') };
    const surroundings = () => ({
      ...{ view, palette: createPalette('light'), language: 'en' as const },
      offsetOf: () => ({ x: 0, y: 0 }),
    });
    const end = () => undefined;

    const { frame } = new Writing(place, scene, surroundings, { onStart: end, onEnd: end });

    const [a, b, c, d, x, y] = frame.matrix;
    expect([a, b, c, d].map((value) => Math.round(value) + 0)).toEqual([0, -2, 2, 0]);
    // Its middle lies on the middle of the line, at 100, 200 on the board.
    expect(a * (frame.width / 2) + c * (frame.height / 2) + x).toBeCloseTo(200);
    expect(b * (frame.width / 2) + d * (frame.height / 2) + y).toBeCloseTo(400);
  });

  it('with nothing changed should not disturb the field', () => {
    const { writing, listener } = setUp();
    expect(writing.frame.lines).toHaveLength(1);
    writing.onFrame(listener);

    writing.follow();

    expect(listener).not.toHaveBeenCalled();
  });

  it('with the field no longer listening should tell it nothing', () => {
    const { writing, listener, moveObject } = setUp();
    const stop = writing.onFrame(listener);
    stop();
    moveObject(30, 0);

    writing.follow();

    expect(listener).not.toHaveBeenCalled();
  });

  it('with the writing ended should say so and tell the field nothing more', () => {
    const { writing, listener, onEnd, moveObject } = setUp();
    writing.onFrame(listener);

    writing.end();
    moveObject(30, 0);
    writing.follow();

    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(listener).not.toHaveBeenCalled();
  });

  it('ZUS-01 AK4: with the object deleted by someone else should stay where it was', () => {
    const { scene, writing } = setUp();
    const before = writing.frame;
    scene.load(new TestDocument());

    writing.follow();

    expect(writing.frame).toBe(before);
  });

  it('with the font not there yet should be there without being seen', () => {
    const { writing } = setUp({ hasFont: false });

    expect(writing.frame).toMatchObject({ color: 'transparent', lines: [], width: 1 });
  });
});
