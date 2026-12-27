import type { Rect } from '@zukumi/model';
import { describe, expect, it, vi } from 'vitest';
import type { Pin } from '../contract.ts';
import { Pins } from './pins.ts';

interface TestElement extends EventTarget {
  readonly style: { display: string; transform: string };
  readonly children: TestElement[];
  readonly attributes: Record<string, string>;
  textContent: string;
}

/** Only what is set on the elements, so that no browser is needed. */
function createHost(): TestElement {
  const create = (): TestElement => {
    const children: TestElement[] = [];
    const attributes: Record<string, string> = {};
    const element = Object.assign(new EventTarget(), {
      children,
      attributes,
      style: { cssText: '', display: '', transform: '' },
      dataset: {},
      textContent: '',
      ownerDocument: { createElement: create },
      getAttribute: (name: string) => attributes[name] ?? null,
      setAttribute: (name: string, value: string) => {
        attributes[name] = value;
      },
      append: (...added: TestElement[]) => children.push(...added),
      replaceChildren: (...added: TestElement[]) => children.splice(0, children.length, ...added),
      remove: () => {
        layerOf(host).splice(layerOf(host).indexOf(element), 1);
      },
    });
    return element;
  };
  const host = create();
  return host;
}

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
  const host = createHost();
  const press = vi.fn<(pin: string) => void>();
  const shown = new Pins(host as unknown as HTMLElement, isForFingers, press);
  shown.update(pins, 'light');
  const place = (rect: Rect | null, offset = 0): void => {
    shown.place(
      () => rect,
      ({ x, y }) => ({ x: x + offset, y }),
      size,
    );
  };
  return { shown, press, place, elements: () => layerOf(host) };
}

const placesOf = (elements: readonly TestElement[]): string[] =>
  elements.map(({ style }) => (style.display === 'none' ? 'hidden' : style.transform));

describe('pins', () => {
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
      size,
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
    expect(button?.attributes['aria-label']).toBe('One unread comment');
  });

  it('with a pin taken away should keep the elements of the others', () => {
    const { shown, elements } = setUp([pinAt('a'), pinAt('b')]);
    const [, second] = elements();

    shown.update([pinAt('b')], 'light');

    expect(elements()).toEqual([second]);
  });
});
