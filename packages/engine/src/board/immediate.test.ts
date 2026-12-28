import type { BoardObject } from '@zukumi/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Layer } from '../render/painter.ts';
import { testMeasure, testObject } from '../test-support.ts';
import { LayerStack } from './layers.ts';
import { setUp } from './test-support.ts';

/** A board with the note "a", and what the next picture of it shows. */
function setUpPictures() {
  const board = setUp();
  const { document, hand, interaction, scene } = board;
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  const stack = new LayerStack();
  const picture = (): readonly Layer[] => {
    for (const entry of scene.layers) scene.layOut(entry);
    return stack.arrange({
      scene,
      held: hand.held === null ? null : { ...hand.held, offset: interaction.carriedBy },
      foreign: [],
      expanded: null,
      marks: [],
      marquee: interaction.marquee,
      guides: [],
      ghost: null,
      announced: { places: new Map(), groups: [] },
      motionRevision: String(hand.revision),
    });
  };
  const change = (object: BoardObject): void => {
    document.put(object);
    scene.refresh([object.id]);
  };
  return { ...board, picture, change };
}

/** Without the number that only says whether something has to be drawn again. */
const drawn = (layers: readonly Layer[]) =>
  layers.map(({ key, groups, offset, lift }) => ({ key, groups, offset, lift }));

const note = (x: number, text = '') => testObject('a', 'note', { x }, text);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('pictures after an input', () => {
  it('NOT-13 AK3: with a note dragged should show it raised at the pointer in the very next picture', () => {
    const { send, picture } = setUpPictures();
    send('pointerdown', 600, 400);
    picture();

    send('pointermove', 640, 410);
    const next = drawn(picture());
    vi.advanceTimersByTime(1000);

    expect(next.find(({ key }) => key === 'held')).toMatchObject({
      offset: { x: 40, y: 10 },
      lift: 1,
      groups: [{ object: 'a' }],
    });
    expect(drawn(picture())).toEqual(next);
  });

  it('NOT-13 AK2: with a note snapped to a neighbour should lie there at once and stay', () => {
    const { change, send, picture } = setUpPictures();
    change(testObject('b', 'note', { x: 300, y: 0 }));
    send('pointerdown', 600, 400);
    send('pointermove', 600, 420);

    // Three units before both upper edges are in line.
    send('pointermove', 600, 403);
    const next = drawn(picture());
    vi.advanceTimersByTime(1000);

    expect(next.find(({ key }) => key === 'held')?.offset).toEqual({ x: 0, y: 0 });
    expect(drawn(picture())).toEqual(next);
  });

  it('NOT-13 AK2: with a note revealed should lie at its place at once and stay', () => {
    const { change, picture } = setUpPictures();
    picture();

    change(testObject('r', 'note', { x: 400, y: 50 }, 'Open'));
    const next = drawn(picture());
    vi.advanceTimersByTime(1000);

    const revealed = next.find(({ groups }) => groups.some(({ object }) => object === 'r'));
    expect(revealed).toMatchObject({ offset: { x: 0, y: 0 }, lift: 0 });
    expect(drawn(picture())).toEqual(next);
  });
});

describe('pictures after a change', () => {
  it('OBJ-14 AK10: with a shape made larger and coloured should be so in the very next picture', () => {
    const { change, picture } = setUpPictures();
    const look = (props: object) => testObject('s', 'shape', { x: 400, y: 300, ...props });
    change(look({ width: 180, height: 120, fill: 'white' }));
    const before = drawn(picture());

    change(look({ width: 300, height: 200, fill: 'mint' }));
    const next = drawn(picture());
    vi.advanceTimersByTime(1000);

    expect(next).not.toEqual(before);
    expect(drawn(picture())).toEqual(next);
  });

  it('NOT-13 AK3: with a move taken back should show the note where it was in the very next picture', () => {
    const { change, picture } = setUpPictures();
    change(note(0));
    const before = drawn(picture());
    change(note(500));
    const moved = drawn(picture());

    change(note(0));
    const next = drawn(picture());
    vi.advanceTimersByTime(1000);

    expect(moved).not.toEqual(before);
    expect(next).toEqual(before);
    expect(drawn(picture())).toEqual(next);
  });

  it('NOT-13 AK3: with a character typed should show it in the very next picture', () => {
    const { change, picture } = setUpPictures();
    change(note(0, 'Hal'));
    picture();

    change(note(0, 'Halt'));
    const next = drawn(picture());
    vi.advanceTimersByTime(1000);

    expect(JSON.stringify(next)).toContain('Halt');
    expect(drawn(picture())).toEqual(next);
  });
});
