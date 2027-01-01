import type { Rect } from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import type { Pin } from '../contract.ts';
import { intersects } from '../geometry.ts';
import { Pins } from './pins.ts';
import { signOf, TestElement } from './test-support.ts';

const layerOf = (host: TestElement): TestElement[] => host.children[0]?.children ?? [];

const note: Rect = { x: 100, y: 200, width: 200, height: 150 };
const size = { width: 800, height: 600 };

function pinAt(object: string, changes: Partial<Pin> = {}): Pin {
  return {
    id: `pin-${object}`,
    anchor: { type: 'object', object },
    label: 'Two comments',
    sign: '2',
    isUnread: false,
    isOpen: false,
    ...changes,
  };
}

function setUp(pins: readonly Pin[], isForFingers = false) {
  const host = new TestElement();
  const press = vi.fn<(pin: string) => void>();
  const shown = new Pins(signOf(host), isForFingers, press);
  shown.update(pins, 'light');
  const place = (rect: Rect | null, offset = 0): void => {
    shown.place(
      () => rect,
      ({ x, y }) => ({ x: x + offset, y }),
      { size, zoom: 1 },
    );
  };
  return { shown, press, place, elements: () => layerOf(host) };
}

const placesOf = (elements: readonly TestElement[]): string[] =>
  elements.map(({ style }) => (style.display === 'none' ? 'hidden' : style.transform));

it('ZUS-07 AK2: with an object should point to its upper right corner', () => {
  const { place, elements } = setUp([pinAt('note')]);

  place(note);

  expect(placesOf(elements())).toEqual(['translate(300.0px, 172.0px)']);
});

it('ZUS-07 AK2: with an object that has moved should move along', () => {
  const { place, elements } = setUp([pinAt('note')]);
  place(note);

  place({ ...note, x: 400, y: 100 });

  expect(placesOf(elements())).toEqual(['translate(600.0px, 72.0px)']);
});

it('ZUS-07 AK1: with a place on the board should point there', () => {
  const { place, elements } = setUp([
    pinAt('none', { anchor: { type: 'point', at: { x: 50, y: 60 } } }),
  ]);

  place(null);

  expect(placesOf(elements())).toEqual(['translate(50.0px, 32.0px)']);
});

it('WRK-11 AK1: with a place beside the slide should be away, also for the keyboard', () => {
  const { shown, elements } = setUp([
    pinAt('none', { anchor: { type: 'point', at: { x: 50, y: 60 } } }),
  ]);

  shown.place(
    () => null,
    (point) => point,
    { size, zoom: 1 },
    () => false,
  );

  expect(placesOf(elements())).toEqual(['hidden']);
});

it('with several at the same object should stand side by side', () => {
  const { place, elements } = setUp([pinAt('note'), pinAt('note', { id: 'second' })]);

  place(note);

  expect(placesOf(elements())).toEqual([
    'translate(300.0px, 172.0px)',
    'translate(336.0px, 172.0px)',
  ]);
});

it('WRK-11 AK1: with several near the edge of a slide should show only those that lie on it', () => {
  const { shown, elements } = setUp([pinAt('note'), pinAt('note', { id: 'second' })]);
  const zoom = 2;
  const slide = { x: 0, y: 0, width: 310, height: 600 };

  shown.place(
    () => note,
    ({ x, y }) => ({ x: x * zoom, y: y * zoom }),
    { size, zoom },
    (place) => intersects(place, slide),
  );

  expect(placesOf(elements())).toEqual(['translate(600.0px, 372.0px)', 'hidden']);
});

it('with an object that is not on the board should be hidden', () => {
  const { place, elements } = setUp([pinAt('note')]);

  place(null);

  expect(placesOf(elements())).toEqual(['hidden']);
});

it('with the view somewhere else should be hidden', () => {
  const { place, elements } = setUp([pinAt('note')]);

  place(note, 900);

  expect(placesOf(elements())).toEqual(['hidden']);
});

it('with fingers should keep its tip at the corner although it is larger', () => {
  const { place, elements } = setUp([pinAt('note')], true);

  place(note);

  expect(placesOf(elements())).toEqual(['translate(292.0px, 164.0px)']);
});

it('ZUS-07 AK1: with a press should say which pin it was', () => {
  const { press, elements } = setUp([pinAt('note')]);

  elements()[0]?.dispatchEvent(new Event('click'));

  expect(press).toHaveBeenCalledExactlyOnceWith('pin-note');
});

it('ZUS-07 AK6: with something unread should show a dot and say so', () => {
  const { elements } = setUp([pinAt('note', { isUnread: true, label: 'One unread comment' })]);

  const [button] = elements();
  expect(button?.children[0]?.children).toHaveLength(1);
  expect(button?.attributes.get('aria-label')).toBe('One unread comment');
});

it('with a pin taken away should keep the elements of the others', () => {
  const { shown, elements } = setUp([pinAt('a'), pinAt('b')]);
  const [, second] = elements();

  shown.update([pinAt('b')], 'light');

  expect(elements()).toEqual([second]);
});
