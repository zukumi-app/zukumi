import { expect, it, vi } from 'vitest';
import { focusArea, focusKind, isEmptyField, nextArea, shownAreas, takesClipboard } from './areas';

const area = (name: string) => ({ name, contains: (other: unknown) => other === name });
const areas = ['canvas', 'toolbar', 'header'].map(area);
const focusOn = (name: string | null) => name as unknown as Node | null;

it.each([
  ['the canvas', 'canvas', 'toolbar'],
  ['the toolbar', 'toolbar', 'header'],
  ['nothing', null, 'canvas'],
])('with F6 and the focus on %s should lead to the next area', (_case, focused, next) => {
  expect(nextArea(areas, focusOn(focused))?.name).toBe(next);
});

it('with F6 in the last area should leave the key to the browser', () => {
  expect(nextArea(areas, focusOn('header'))).toBeNull();
});

const control = ({ tabIndex = 0, isVisible = true } = {}) => ({
  tabIndex,
  checkVisibility: () => isVisible,
  focus: vi.fn(),
});

it('BAR-04 AK2: with F6 should go through the areas with a control, from the canvas to the header', () => {
  const controls = new Map([
    ['header', [control()]],
    ['canvas', [control()]],
    ['strip', []],
    ['selection', [control({ isVisible: false })]],
    ['zoom', [control({ tabIndex: -1 })]],
    ['toolbar', [control({ isVisible: false }), control()]],
  ]);
  const page = {
    querySelectorAll: (selector: string) =>
      [...controls]
        .filter(([name]) => selector === `[data-area="${name}"]`)
        .map(([name, inside]) => ({ name, querySelectorAll: () => inside })),
  } as unknown as ParentNode;

  const names = shownAreas(page).map((area) => (area as unknown as { name: string }).name);

  expect(names).toEqual(['canvas', 'toolbar', 'header']);
});

it('BAR-04 AK2: with an area reached should focus the control that is its stop', () => {
  const [other, hidden, stop] = [
    control({ tabIndex: -1 }),
    control({ isVisible: false }),
    control(),
  ];
  const bar = { querySelectorAll: () => [other, hidden, stop] };

  focusArea(bar as unknown as HTMLElement);

  expect(stop.focus).toHaveBeenCalledTimes(1);
  expect(other.focus).not.toHaveBeenCalled();
  expect(hidden.focus).not.toHaveBeenCalled();
});

/** An element that lies within others, each named by what a selector looks for. */
class FakeElement {
  readonly #within: readonly string[];
  constructor(...within: string[]) {
    this.#within = within;
  }
  closest(selector: string): FakeElement | null {
    return this.#within.some((name) => selector.includes(name)) ? this : null;
  }
}

it.each([
  ['nothing', null, 'canvas'],
  ['an object on the canvas', new FakeElement('canvas'), 'canvas'],
  [
    'a note that waits for its first character',
    new FakeElement('canvas', 'data-waiting'),
    'canvas',
  ],
  ['a pin on the canvas', new FakeElement('canvas', 'button'), 'control'],
  ['the name of the board', new FakeElement('input'), 'field'],
  ['a field in a dialog', new FakeElement('role="dialog"', 'input'), 'dialog'],
  ['a warning over the board', new FakeElement('role="alertdialog"'), 'dialog'],
  ['an open menu', new FakeElement('role="menu"'), 'dialog'],
  ['a button of a bar', new FakeElement('button'), 'control'],
])('ZFL-12 AK1: with the focus on %s should know whose keys they are', (_case, target, kind) => {
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('document', { body: new FakeElement(), querySelector: () => null });
  const canvas = { contains: (other: FakeElement) => other.closest('canvas') !== null };

  const found = focusKind(
    target as unknown as EventTarget | null,
    canvas as unknown as HTMLElement,
  );

  expect(found).toBe(kind);
  vi.unstubAllGlobals();
});

it.each([
  ['one empty line', { childElementCount: 1, textContent: '' }, true],
  ['a character', { childElementCount: 1, textContent: 'a' }, false],
  ['two empty lines', { childElementCount: 2, textContent: '' }, false],
])(
  'OBJ-04 AK14: with %s in the field should know whether it is empty',
  (_case, content, isEmpty) => {
    vi.stubGlobal('Element', FakeElement);
    const field = Object.assign(new FakeElement('contenteditable="true"'), content);
    const page = (holds: boolean) => ({ contains: () => holds }) as unknown as HTMLElement;

    expect(isEmptyField(field as unknown as EventTarget, page(true))).toBe(isEmpty);
    expect(isEmptyField(field as unknown as EventTarget, page(false))).toBe(false);

    vi.unstubAllGlobals();
  },
);

it('BAR-04 AK2: with the focus lost below an open menu should leave the keys to the menu', () => {
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('document', { body: new FakeElement(), querySelector: () => new FakeElement() });

  expect(focusKind(null, {} as HTMLElement)).toBe('dialog');

  vi.unstubAllGlobals();
});

it.each([
  ['copy', 'the canvas', new FakeElement('canvas'), true, true],
  ['copy', 'a button', new FakeElement('button'), true, true],
  ['copy', 'a button and text marked in a panel', new FakeElement('button'), false, false],
  ['cut', 'a button', new FakeElement('button'), true, true],
  ['cut', 'a button and text marked in a panel', new FakeElement('button'), false, false],
  ['paste', 'a button and text marked in a panel', new FakeElement('button'), false, true],
  ['paste', 'a field', new FakeElement('input'), true, false],
  ['paste', 'an open menu', new FakeElement('role="menu"'), true, false],
])(
  'ZFL-12 AK1: with %s and the focus on %s should know whether the board is meant',
  (type, _case, activeElement, isCollapsed, isMeant) => {
    vi.stubGlobal('Element', FakeElement);
    vi.stubGlobal('document', {
      activeElement,
      body: new FakeElement(),
      querySelector: () => null,
      getSelection: () => ({ isCollapsed }),
    });
    const canvas = { contains: (other: FakeElement) => other.closest('canvas') !== null };

    const found = takesClipboard(type, canvas as unknown as HTMLElement);

    expect(found).toBe(isMeant);
    vi.unstubAllGlobals();
  },
);
