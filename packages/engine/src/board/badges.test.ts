import { kinds, type Rect } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { Badge } from '../contract.ts';
import { viewOf } from '../kinds/index.ts';
import { nothingLaidOut, testObject } from '../test-support.ts';
import { lineHeightOf } from '../text/index.ts';
import { insetOn, reachBelow } from './badge-place.ts';
import { Badges } from './badges.ts';

interface TestElement {
  readonly style: { display: string; transform: string; width: string; fontSize: string };
  readonly children: TestElement[];
  textContent: string;
}

/** Only what is set on the elements, so that no browser is needed. */
function createLayer(): TestElement {
  const create = (parent: TestElement[]): TestElement => {
    const children: TestElement[] = [];
    const element = {
      children,
      style: { cssText: '', display: '', transform: '', width: '', fontSize: '' },
      textContent: '',
      ownerDocument: { createElement: () => create(children) },
      setAttribute: () => undefined,
      append: (...added: TestElement[]) => children.push(...added),
      replaceChildren: (...added: TestElement[]) => children.splice(0, children.length, ...added),
      remove: () => parent.splice(parent.indexOf(element), 1),
    };
    return element;
  };
  return create([]);
}

const note: Rect = { x: 100, y: 200, width: 200, height: 150 };
const size = { width: 1600, height: 1600 };

function votes(object: string, text: string, isStrong = false): Badge {
  return { object, corner: 'right', text, isStrong };
}

function setUp(badges: readonly Badge[]) {
  const layer = createLayer();
  const shown = new Badges(layer as unknown as HTMLElement);
  shown.update(badges, 'light');
  const place = (rect: Rect | null, zoom = 1, offset = 0): void => {
    shown.place(
      () => rect,
      ({ x, y }) => ({ x: x * zoom + offset, y: y * zoom }),
      size,
      zoom,
      () => 12,
    );
  };
  return { shown, place, rows: () => layer.children };
}

/** The texts at each corner of an object. */
const textsOf = (row: TestElement | undefined) =>
  row?.children.map(({ children }) => children.map(({ textContent }) => textContent));

describe('badges', () => {
  it('WRK-07 AK4: with votes at a note should stand along its lower edge', () => {
    const { place, rows } = setUp([votes('note', '3')]);

    place(note);

    expect(rows()[0]?.style).toMatchObject({
      transform: 'translate(100.0px, 338.0px) scale(1)',
      width: '200px',
    });
  });

  // Text of 12 px and plates of 24 px, each no smaller than 6 px on the screen.
  it.each([
    { zoom: 0.1, transform: undefined, display: 'none', fontSize: undefined },
    {
      zoom: 0.25,
      transform: 'translate(25.0px, 84.5px) scale(0.25)',
      display: 'flex',
      fontSize: '0',
    },
    {
      zoom: 0.5,
      transform: 'translate(50.0px, 169.0px) scale(0.5)',
      display: 'flex',
      fontSize: '12px',
    },
    {
      zoom: 1,
      transform: 'translate(100.0px, 338.0px) scale(1)',
      display: 'flex',
      fontSize: '12px',
    },
    {
      zoom: 4,
      transform: 'translate(400.0px, 1352.0px) scale(4)',
      display: 'flex',
      fontSize: '12px',
    },
  ])(
    'NOT-08 AK2, WRK-07 AK4: with a zoom of $zoom should keep place and size on the note',
    ({ zoom, ...style }) => {
      const { place, rows } = setUp([votes('note', '3')]);

      place(note, zoom);

      const { transform, display, fontSize } = rows()[0]?.style ?? {};
      expect({
        display,
        transform: transform === '' ? undefined : transform,
        fontSize: fontSize === '' ? undefined : fontSize,
      }).toEqual(style);
    },
  );

  it('with several at the same object should show them in one row', () => {
    const { rows } = setUp([votes('note', '3'), votes('note', '5'), votes('other', '1')]);

    expect(rows().map(textsOf)).toEqual([[['3', '5']], [['1']]]);
  });

  it('NOT-08 AK2: with a reaction should show it in front of the votes', () => {
    const { rows } = setUp([votes('note', '3'), { ...votes('note', '2'), corner: 'left' }]);

    expect(rows().map(textsOf)).toEqual([[['2'], ['3']]]);
  });

  it('with another number should show it in the same place', () => {
    const { shown, rows } = setUp([votes('note', '3')]);
    const [before] = rows();

    shown.update([votes('note', '4')], 'light');

    expect(rows()).toEqual([before]);
    expect(textsOf(before)).toEqual([['4']]);
  });

  it('with the votes taken back should disappear', () => {
    const { shown, rows } = setUp([votes('note', '3'), votes('other', '1')]);

    shown.update([votes('other', '1')], 'light');

    expect(rows().map(textsOf)).toEqual([[['1']]]);
  });

  it.each([
    ['an object that is not on the board', null, 1, 0],
    ['the view somewhere else', note, 1, -900],
    ['the whole board in view', note, 0.02, 0],
  ])('WRK-07 AK4: with %s should be hidden', (_case, rect, zoom, offset) => {
    const { place, rows } = setUp([votes('note', '3')]);

    place(rect, zoom, offset);

    expect(rows()[0]?.style.display).toBe('none');
  });
});

describe('badges and the words at the lower edge', () => {
  it.each([
    ['a small note', { scale: 0.7 }],
    ['a note', {}],
    ['a large note', { scale: 1.4 }],
    ['a small wide note', { format: 'wide', scale: 0.7 }],
  ] as const)('NOT-08 AK2: with %s should leave its footer free', (_, props) => {
    const note = testObject('a', 'note', props);
    const { y, scale } = viewOf(note).textBox(note, 'origin', [], nothingLaidOut);
    const place = { x: 0, y: 0, order: 'V00001' };
    const { height } = kinds.note.size({ ...kinds.note.defaults(), ...place, ...props });
    const endOfWords = (y + lineHeightOf(12)) * scale;

    const top = Number(height) - insetOn(note);

    expect(top).toBeGreaterThanOrEqual(endOfWords - 0.001);
  });

  it('WRK-07 AK4: with an object without words at its edge should lie on it by half', () => {
    expect(insetOn(testObject('a', 'shape'))).toBe(12);
  });

  it('WRK-07 AK4: with a note should reach further below it than below a shape', () => {
    expect(reachBelow(testObject('a', 'shape'))).toBe(12);
    expect(reachBelow(testObject('a', 'note'))).toBeGreaterThan(12);
  });
});
