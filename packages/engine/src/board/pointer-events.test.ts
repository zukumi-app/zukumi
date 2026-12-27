import type { Point } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { EngineSettings } from '../contract.ts';
import type { PointerInput } from '../tools/tool.ts';
import { listenToPointers } from './pointer-events.ts';

type Reaction =
  | { readonly type: 'scroll'; readonly by: Point }
  | { readonly type: 'zoom'; readonly factor: number; readonly anchor: Point };

/** Only what is read of the elements, so that no browser is needed. */
function createElement(ownerDocument: EventTarget): HTMLElement {
  return Object.assign(new EventTarget(), {
    ownerDocument,
    clientHeight: 600,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: () => undefined,
  }) as unknown as HTMLElement;
}

const pointer = {
  ...{ shiftKey: false, ctrlKey: false, altKey: false, metaKey: false },
  ...{ pointerId: 1, pointerType: 'mouse', button: 0, clientX: 30, clientY: 40 },
};

function setUp(settings: Partial<Pick<EngineSettings, 'wheel' | 'addKey'>> = {}) {
  const page = new EventTarget();
  const [host, root] = [createElement(page), createElement(page)];
  const reactions: Reaction[] = [];
  const inputs: PointerInput[] = [];
  const stop = listenToPointers(host, root, {
    settings: () => ({ wheel: 'pan', addKey: 'control', ...settings }),
    pointer: (input) => {
      inputs.push(input);
    },
    scroll: (by) => {
      reactions.push({ type: 'scroll', by });
    },
    zoom: (factor, anchor) => {
      reactions.push({ type: 'zoom', factor, anchor });
    },
    lose: () => undefined,
    hover: () => undefined,
    menu: () => undefined,
  });
  return {
    page,
    reactions,
    inputs,
    stop,
    turnWheel: (event: Partial<WheelEvent>): void => {
      const place = { deltaX: 0, deltaY: 0, deltaMode: 0, clientX: 30, clientY: 40 };
      host.dispatchEvent(Object.assign(new Event('wheel'), place, event));
    },
    press: (event: Partial<PointerEvent>): void => {
      root.dispatchEvent(Object.assign(new Event('pointerdown'), pointer, event));
    },
    move: (event: Partial<PointerEvent>): void => {
      root.dispatchEvent(Object.assign(new Event('pointermove'), pointer, event));
    },
    end: (type: string, event: Partial<PointerEvent>): void => {
      root.dispatchEvent(Object.assign(new Event(type), pointer, event));
    },
    hold: (type: 'keydown' | 'keyup', keys: Partial<KeyboardEvent>): void => {
      const none = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false };
      page.dispatchEvent(Object.assign(new Event(type), none, { repeat: false }, keys));
    },
  };
}

describe('wheel', () => {
  it('ZFL-01 AK5: with the wheel as delivered should move the view', () => {
    const { turnWheel, reactions } = setUp();

    turnWheel({ deltaX: 5, deltaY: 100 });

    expect(reactions).toEqual([{ type: 'scroll', by: { x: -5, y: -100 } }]);
  });

  it('ZFL-01 AK5: with "wheel zooms" switched on should zoom at the pointer', () => {
    const { turnWheel, reactions } = setUp({ wheel: 'zoom' });

    turnWheel({ deltaY: -100 });

    expect(reactions).toEqual([{ type: 'zoom', factor: Math.exp(0.2), anchor: { x: 30, y: 40 } }]);
  });

  it.each(['ctrlKey', 'metaKey'] as const)('with %s should always zoom', (key) => {
    const { turnWheel, reactions } = setUp({ wheel: 'pan' });

    turnWheel({ deltaY: -100, [key]: true });

    expect(reactions.map(({ type }) => type)).toEqual(['zoom']);
  });

  it.each([
    ['apart', 1.5],
    ['together', 0.5],
  ])(
    'ZFL-01 AK3: with two fingers moved %s on a trackpad should zoom as far as they have moved',
    (_, scale) => {
      const { turnWheel, reactions } = setUp();
      const events = 20;

      // Browsers report them as a wheel with Ctrl, in hundredths of the logarithm.
      for (let event = 0; event < events; event += 1) {
        turnWheel({ deltaY: (-100 * Math.log(scale)) / events, ctrlKey: true });
      }

      const factors = reactions.map((each) => (each.type === 'zoom' ? each.factor : Number.NaN));
      expect(factors.reduce((product, factor) => product * factor, 1)).toBeCloseTo(scale, 9);
    },
  );

  it.each([
    ['Ctrl', { ctrlKey: true }],
    ['⌘', { metaKey: true }],
  ])('ZFL-01 AK3: with %s held should zoom by the usual step for each notch', (_, keys) => {
    const { hold, turnWheel, reactions } = setUp();

    hold('keydown', keys);
    turnWheel({ deltaY: -100, ...keys });

    expect(reactions).toMatchObject([{ type: 'zoom', factor: Math.exp(0.2) }]);
  });

  it('ZFL-01 AK3: with Ctrl let go again should follow the fingers', () => {
    const { hold, turnWheel, reactions } = setUp();
    hold('keydown', { ctrlKey: true });
    hold('keyup', {});

    turnWheel({ deltaY: -10, ctrlKey: true });

    expect(reactions).toMatchObject([{ type: 'zoom', factor: Math.exp(0.1) }]);
  });

  it('ZFL-01 AK3: with Ctrl let go in another window should follow the fingers once the pointer has moved', () => {
    const { hold, move, turnWheel, reactions } = setUp();
    hold('keydown', { ctrlKey: true });
    move({ ctrlKey: false });

    turnWheel({ deltaY: -10, ctrlKey: true });

    expect(reactions).toMatchObject([{ type: 'zoom', factor: Math.exp(0.1) }]);
  });

  it.each(['pan', 'zoom'] as const)(
    'with Shift and the wheel set to %s should move sideways',
    (wheel) => {
      const { turnWheel, reactions } = setUp({ wheel });

      turnWheel({ deltaY: 100, shiftKey: true });

      expect(reactions).toEqual([{ type: 'scroll', by: { x: -100, y: 0 } }]);
    },
  );

  it.each([
    ['a strong turn', { deltaY: -5000 }],
    ['fingers spread at once', { deltaY: -100, ctrlKey: true }],
  ])('with %s should limit the step', (_, event) => {
    const { turnWheel, reactions } = setUp({ wheel: 'zoom' });

    turnWheel(event);

    expect(reactions).toMatchObject([{ type: 'zoom', factor: 1.35 }]);
  });

  it('with listening stopped should ignore the wheel', () => {
    const { turnWheel, reactions, stop } = setUp();

    stop();
    turnWheel({ deltaY: 100 });

    expect(reactions).toEqual([]);
  });
});

describe('double click', () => {
  it('with two presses at the same place should count both', () => {
    const { press, inputs } = setUp();

    press({});
    press({});

    expect(inputs.map(({ clicks }) => clicks)).toEqual([1, 2]);
  });

  it.each([
    ['a press beside the canvas', new Event('pointerdown'), 1],
    ['a key', Object.assign(new Event('keydown'), { repeat: false }), 1],
    // Whoever holds a key while clicking does nothing in between.
    ['a key that is held', Object.assign(new Event('keydown'), { repeat: true }), 2],
  ])('with %s in between should count %i', (_case, event, count) => {
    const { page, press, inputs } = setUp();
    press({});

    page.dispatchEvent(event);
    press({});

    expect(inputs.at(-1)?.clicks).toBe(count);
  });
});

describe('keys during a press', () => {
  it.each([
    { addKey: 'control', key: 'ctrlKey', adds: true, exact: true },
    { addKey: 'control', key: 'metaKey', adds: false, exact: false },
    { addKey: 'meta', key: 'metaKey', adds: true, exact: true },
    // On a Mac this opens the menu.
    { addKey: 'meta', key: 'ctrlKey', adds: false, exact: false },
    { addKey: 'meta', key: 'shiftKey', adds: true, exact: false },
  ] as const)(
    'ZFL-04 AK2, ZFL-07 AK2: with $key, and $addKey as the key, should report adds: $adds, exact: $exact',
    ({ addKey, key, adds, exact }) => {
      const { press, inputs } = setUp({ addKey });

      press({ [key]: true });

      expect(inputs).toMatchObject([{ type: 'down', adds, exact }]);
    },
  );
});

describe('keys while the pointer rests', () => {
  it.each([
    ['Shift', { shiftKey: true }, { shift: true, exact: false, alt: false, adds: true }],
    ['Ctrl', { ctrlKey: true }, { shift: false, exact: true, alt: false, adds: true }],
    ['Alt', { altKey: true }, { shift: false, exact: false, alt: true, adds: false }],
  ])(
    'OBJ-04 AK23, OBJ-06 AK5: with %s pressed and let go should report both at the same place',
    (_, keys, expected) => {
      const { press, move, hold, inputs } = setUp();
      press({});
      move({ clientX: 90, clientY: 70 });

      hold('keydown', keys);
      hold('keyup', {});

      const place = { type: 'move', at: { x: 90, y: 70 }, trail: [], pointer: 1 };
      const without = { shift: false, exact: false, alt: false, adds: false };
      expect(inputs.slice(2)).toMatchObject([
        { ...place, ...expected },
        { ...place, ...without },
      ]);
    },
  );

  it('should report nothing when a held key repeats or another key is pressed', () => {
    const { press, hold, inputs } = setUp();
    press({ shiftKey: true });

    hold('keydown', { shiftKey: true, repeat: true });
    hold('keydown', { shiftKey: true, key: 'x' });

    expect(inputs).toHaveLength(1);
  });

  it.each([
    ['a mouse has left', 'pointerleave', 'mouse'],
    ['the browser has taken the pointer away', 'pointercancel', 'mouse'],
    ['a pen has been lifted', 'pointerup', 'pen'],
    ['a finger has been lifted', 'pointerup', 'touch'],
  ])('should report nothing when %s', (_, type, pointerType) => {
    const { press, hold, end, inputs } = setUp();
    press({ pointerType });
    end(type, { pointerType });
    const before = inputs.length;

    hold('keydown', { shiftKey: true });

    expect(inputs).toHaveLength(before);
  });
});

describe('pressure', () => {
  it.each([0.1, 0.9])(
    'OBJ-06 AK2: with a pen pressed at %d should hand on what it reports',
    (pressure) => {
      const { press, inputs } = setUp();

      press({ pointerType: 'pen', pressure });

      expect(inputs[0]?.trail.map((place) => place.pressure)).toEqual([pressure]);
    },
  );

  it.each(['mouse', 'touch'])(
    'OBJ-06 AK2: with a %s should draw equally wide, whatever the browser reports',
    (pointerType) => {
      const { press, inputs } = setUp();

      for (const pressure of [0, 0.3, 1]) press({ pointerType, pressure });

      const pressures = inputs.flatMap(({ trail }) => trail.map((place) => place.pressure));
      expect(new Set(pressures).size).toBe(1);
      expect(pressures).toHaveLength(3);
    },
  );
});
