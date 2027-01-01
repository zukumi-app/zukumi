import type { Point, PresentPerson } from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import { createPalette } from '../render/palette.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { ForeignMoves } from './others.ts';
import { ForeignPointers } from './pointers.ts';
import { signOf, TestElement } from './test-support.ts';
import { Trails } from './trails.ts';

function createLayer(): { layer: TestElement; pointers: TestElement[] } {
  const layer = new TestElement();
  return { layer, pointers: layer.children };
}

function person(pointer: Point): PresentPerson {
  return {
    connection: 'c1',
    account: 'p1',
    name: 'Person B',
    color: 'ocean',
    label: null,
    presence: { pointer, selection: [], writing: null, moving: null },
  };
}

const palette = createPalette('light');
const FRAME = 16;

/** A person who draws with the laser pointer. */
function drawing() {
  const { layer } = createLayer();
  const foreign = new ForeignPointers(signOf(layer));
  const trails = new Trails(signOf(layer), palette);
  // It then only tells when it goes.
  trails.reducedMotion = true;
  foreign.trails = trails;
  const draw = vi.spyOn(trails, 'draw');
  /** Every place of the trail in order. */
  const drawn = () => draw.mock.calls.map(([, , { x }]) => x);
  const report = (x: number | null, isDrawing: boolean, now: number): void => {
    const { presence, ...rest } = person({ x: x ?? 0, y: 0 });
    const pointer = x === null ? null : { x, y: 0 };
    const told = { ...presence, pointer, ...(isDrawing && { laser: true as const }) };
    foreign.update([{ ...rest, presence: told }], palette, now);
  };
  const pass = (now: number): void => {
    foreign.advance(FRAME, now, (point) => point, { width: 800, height: 600 });
  };
  return { drawn, trails, report, pass };
}

/** Shows a pointer at 0, 0 that is then reported at 100, 0, one frame later. */
function moveOnce(reducedMotion: boolean): { shown: TestElement; isGliding: boolean } {
  const { layer, pointers } = createLayer();
  const foreign = new ForeignPointers(signOf(layer));
  foreign.reducedMotion = reducedMotion;
  foreign.update([person({ x: 0, y: 0 })], palette, 0);
  foreign.update([person({ x: 100, y: 0 })], palette, 50);
  const isGliding = foreign.advance(FRAME, 66, (point) => point, { width: 800, height: 600 });
  const [shown] = pointers;
  if (shown === undefined) throw new Error('There is no pointer.');
  return { shown, isGliding };
}

const placeOf = ({ style }: TestElement): number => Number(/[\d.]+/.exec(style.transform)?.[0]);

it('ZUS-02 AK1: with a new position should glide there instead of jumping', () => {
  const { shown, isGliding } = moveOnce(false);

  expect(placeOf(shown)).toBeGreaterThan(10);
  expect(placeOf(shown)).toBeLessThan(100);
  expect(isGliding).toBe(true);
});

it.each([
  ['of its own', 'moving'],
  ['among the gathered ones', { x: 50, y: 50 }],
] as const)(
  'ZUS-02 AK1: with a pointer %s that has just come should not show it before it has its place',
  (...[, at]) => {
    const { layer, pointers } = createLayer();
    const foreign = new ForeignPointers(signOf(layer));

    foreign.update([person({ x: 40, y: 0 })], palette, 0, at);
    const before = pointers.map(({ hidden }) => hidden);
    foreign.advance(FRAME, 16, (point) => point, { width: 800, height: 600 });

    expect(before).toEqual([true]);
    expect(pointers.map(({ hidden }) => hidden)).toEqual([false]);
  },
);

it('BAR-07 AK2: with reduced motion should be there at once', () => {
  const { shown } = moveOnce(true);

  expect(placeOf(shown)).toBe(100);
});

it('ZUS-02 AK1: with one pointer forgotten should still tell when the next one goes', () => {
  const foreign = new ForeignPointers(signOf(createLayer().layer));
  const first = { ...person({ x: 0, y: 0 }), connection: 'first' };
  const second = { ...person({ x: 0, y: 0 }), connection: 'second' };
  foreign.update([first], palette, 0);
  foreign.update([first, second], palette, 5_000);

  expect([foreign.nextChange(9_999), foreign.nextChange(10_001)]).toEqual([10_000, 15_000]);
  expect(foreign.nextChange(15_001)).toBeNull();
});

it('ZUS-02 AK1: with nobody moving it should hide the pointer after ten seconds, counted anew with each move', () => {
  const { layer, pointers } = createLayer();
  const foreign = new ForeignPointers(signOf(layer));
  const isHiddenAt = (now: number) => {
    foreign.advance(FRAME, now, (point) => point, { width: 800, height: 600 });
    return pointers[0]?.hidden;
  };
  foreign.update([person({ x: 0, y: 0 })], palette, 0);
  const first = [isHiddenAt(9_999), isHiddenAt(10_000)];

  foreign.update([person({ x: 100, y: 0 })], palette, 12_000);
  const second = [isHiddenAt(12_001), isHiddenAt(21_999), isHiddenAt(22_000)];

  expect(first).toEqual([false, true]);
  expect(second).toEqual([false, false, true]);
});

it('ZFL-05 AK2: with an object dragged along should keep the pointer and the object together', () => {
  const { layer, pointers } = createLayer();
  const [foreign, moves] = [new ForeignPointers(signOf(layer)), new ForeignMoves()];
  const document = new TestDocument(testObject('a', 'note'));
  const report = (x: number, now: number): void => {
    const { presence, ...rest } = person({ x, y: 0 });
    const moving = { objects: ['a'], dx: x, dy: 0 };
    const people = [{ ...rest, presence: { ...presence, moving } }];
    foreign.update(people, palette, now);
    moves.update(people, document, now);
  };
  report(0, 0);
  report(100, 50);

  const places = [66, 82, 98].map((now) => {
    foreign.advance(FRAME, now, (point) => point, { width: 800, height: 600 });
    moves.advance(FRAME, now);
    const [shown] = pointers;
    const pointer = shown === undefined ? undefined : placeOf(shown);
    return [pointer, moves.shown[0]?.offset.x ?? Number.NaN] as const;
  });

  expect(places[0]?.[1]).toBeLessThan(places[2]?.[1] ?? 0);
  for (const [pointer, object] of places) expect(pointer).toBeCloseTo(object, 1);
});

it('ZUS-12 AK1: with somebody pressing and letting go should draw exactly from there to there', () => {
  const { drawn, trails, report, pass } = drawing();
  report(0, false, 0);
  pass(16);

  report(100, true, 50);
  pass(66);
  report(200, true, 100);
  pass(116);
  report(260, false, 150);
  pass(166);

  expect([drawn()[0], drawn().at(-1)]).toEqual([100, 260]);
  expect(drawn()).toEqual(drawn().toSorted((a, b) => a - b));
  // It is finished.
  expect(trails.nextChange(150)).toBe(1_650);
});

it('ZUS-12 AK2: with a finger lifted should keep the trail for its time', () => {
  const { drawn, trails, report, pass } = drawing();
  report(100, true, 0);
  pass(16);
  report(200, true, 50);

  report(null, false, 100);

  expect(drawn().at(-1)).toBe(200);
  expect(trails.nextChange(100)).toBe(1_600);
});

it('ZUS-02 AK1: with a person should show arrow and name in their colour', () => {
  const { shown } = moveOnce(false);

  const [arrow, label] = shown.children;
  expect(arrow?.style.cssText).toContain(`fill:${palette.css('person-ocean')}`);
  expect(label?.style.cssText).toContain(`background:${palette.css('person-ocean')}`);
  expect(label?.textContent).toBe('Person B');
});

const size = { width: 800, height: 600 };
const at = { x: 300, y: 200 };

/** What anybody could read from the pointers. */
function shownFor(foreign: ForeignPointers, pointers: TestElement[], now: number): unknown[] {
  foreign.advance(FRAME, now, (point) => point, size);
  return pointers.map(({ style, hidden, children }) => ({
    ...{ place: style.transform, hidden },
    children: children.map((child) => [child.style.cssText, child.textContent]),
  }));
}

function others(...places: Point[]): PresentPerson[] {
  const colors = ['ocean', 'berry', 'indigo'] as const;
  return places.map((place, index) => ({
    ...person(place),
    connection: `c${String(index)}`,
    name: `Person ${String(index)}`,
    color: colors[index] ?? 'ocean',
  }));
}

it('WRK-04 AK12, AK13: with people at other places and in another order should look exactly the same', () => {
  const people = others({ x: 1, y: 1 }, { x: 500, y: 90 }, { x: 20, y: 300 });
  const looks = [people, people.toReversed(), others(at, at, at)].map((present) => {
    const { layer, pointers } = createLayer();
    const foreign = new ForeignPointers(signOf(layer));
    foreign.update(present, palette, 0, at);
    return shownFor(foreign, pointers, 60_000);
  });

  expect(looks[0]).toHaveLength(3);
  expect(looks[1]).toEqual(looks[0]);
  expect(looks[2]).toEqual(looks[0]);
  expect(JSON.stringify(looks)).not.toContain('Person');
});

it('WRK-04 AK12: with somebody moving should stay where they are, without gliding', () => {
  const { layer, pointers } = createLayer();
  const foreign = new ForeignPointers(signOf(layer));
  foreign.update(others({ x: 1, y: 1 }), palette, 0, at);
  const before = shownFor(foreign, pointers, 10);

  foreign.update(others({ x: 700, y: 500 }), palette, 20, at);

  expect(foreign.advance(FRAME, 30, (point) => point, size)).toBe(false);
  expect(shownFor(foreign, pointers, 40)).toEqual(before);
});

it('WRK-04 AK14: with the mode turned off should name them at once and move them with their next movement', () => {
  const { layer, pointers } = createLayer();
  const foreign = new ForeignPointers(signOf(layer));
  const resting = { ...person(at), presence: { ...person(at).presence, pointer: null } };
  foreign.update([resting], palette, 0, at);

  foreign.update([resting], palette, 100);
  foreign.advance(FRAME, 110, (point) => point, size);
  const waiting = pointers.at(-1);
  const placed = [waiting?.style.transform, waiting?.children.at(-1)?.textContent];
  foreign.update([person({ x: 700, y: 500 })], palette, 200);
  foreign.advance(FRAME, 210, (point) => point, size);

  expect(placed).toEqual(['translate(300.0px, 200.0px)', 'Person B']);
  expect(pointers.at(-1)?.style.transform).toBe('translate(700.0px, 500.0px)');
});

const inHand = (place: Point): PresentPerson => {
  const { presence, ...rest } = person(place);
  return { ...rest, presence: { ...presence, laser: true } };
};

it('ZUS-12 AK3: with only the laser wanted should show nobody who just points', () => {
  const { layer, pointers } = createLayer();
  const foreign = new ForeignPointers(signOf(layer));

  foreign.update(others(at, { x: 1, y: 1 }), palette, 0, 'laser');

  expect(pointers).toHaveLength(0);
});

it('ZUS-12 AK3: with only the laser wanted should show name and trail while the person draws, up to where they let go', () => {
  const { layer, pointers } = createLayer();
  const foreign = new ForeignPointers(signOf(layer));
  const trails = new Trails(signOf(new TestElement()), palette);
  trails.reducedMotion = true;
  foreign.trails = trails;
  const draw = vi.spyOn(trails, 'draw');
  foreign.update([inHand(at)], palette, 0, 'laser');
  foreign.advance(FRAME, 16, (point) => point, size);
  const label = pointers.at(-1)?.children.at(-1)?.textContent;

  foreign.update([person({ x: 700, y: 500 })], palette, 100, 'laser');

  expect(label).toBe('Person B');
  expect(pointers).toHaveLength(0);
  expect(draw.mock.lastCall?.[2]).toEqual({ x: 700, y: 500 });
  expect(trails.nextChange(100)).toBe(1_600);
});

it('ZUS-12 AK3: with the pointers hidden meanwhile should take away who does not draw', () => {
  const { layer, pointers } = createLayer();
  const foreign = new ForeignPointers(signOf(layer));
  foreign.update([person(at)], palette, 0);
  const before = pointers.length;

  foreign.update([person(at)], palette, 10, 'laser');

  expect([before, pointers.length]).toEqual([1, 0]);
});
