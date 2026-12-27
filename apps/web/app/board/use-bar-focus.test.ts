import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountSetup } from './test-support';
import { useBarFocus } from './use-bar-focus';

/** Only what is read of the elements, so that no browser is needed. */
class FakeElement {
  readonly #within: string;
  readonly #isExpanded: boolean;
  constructor(within: string, isExpanded = false) {
    this.#within = within;
    this.#isExpanded = isExpanded;
  }
  closest(selector: string): FakeElement | null {
    return selector.includes(this.#within) ? this : null;
  }
  getAttribute(): string {
    return String(this.#isExpanded);
  }
}

const toBoard = vi.fn();
const body = new FakeElement('body');
let page: EventTarget & { activeElement: FakeElement; body: FakeElement };

beforeEach(() => {
  toBoard.mockReset();
  page = Object.assign(new EventTarget(), { activeElement: body, body });
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('document', page);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open() {
  const { result, unmount } = mountSetup(() => useBarFocus(toBoard));
  return {
    ...result,
    unmount,
    click: (target: FakeElement, detail = 1) =>
      result.onClick({ target, detail } as unknown as MouseEvent),
    use: (type: 'pointerdown' | 'keydown', target: FakeElement) => {
      const event = new Event(type);
      Object.defineProperty(event, 'target', { value: target });
      page.dispatchEvent(event);
    },
  };
}

it('ZFL-01 AK2: with a button of a bar clicked should give the keys back to the board', async () => {
  const button = new FakeElement('button');
  page.activeElement = button;

  await open().click(button);

  expect(toBoard).toHaveBeenCalledTimes(1);
});

it('ZFL-01 AK2: with a browser that leaves the focus out of buttons should do the same', async () => {
  await open().click(new FakeElement('button'));

  expect(toBoard).toHaveBeenCalledTimes(1);
});

it.each([
  ['a key or a screen reader', new FakeElement('button'), 0],
  ['a click that opens a menu', new FakeElement('button', true), 1],
  ['a click beside the buttons', new FakeElement('div'), 1],
])('ZFL-12 AK1: with %s should leave the focus in the bar', async (_case, target, detail) => {
  page.activeElement = target;

  await open().click(target, detail);

  expect(toBoard).not.toHaveBeenCalled();
});

it('ZFL-12 AK1: with a click that has led into a field should leave the focus there', async () => {
  page.activeElement = new FakeElement('input');

  await open().click(new FakeElement('button'));

  expect(toBoard).not.toHaveBeenCalled();
});

it('ZFL-01 AK2: with a menu left with the pointer should go on to the board, once', () => {
  const { use, onFocusin } = open();
  use('pointerdown', new FakeElement('role="menu"'));

  onFocusin();
  onFocusin();

  expect(toBoard).toHaveBeenCalledTimes(1);
});

it.each([
  ['a menu left with a key', ['pointerdown', 'keydown']],
  ['a press on the bar itself', []],
] as const)('ZFL-12 AK1: with %s should keep the focus in the bar', (_case, before) => {
  const { use, onFocusin } = open();
  for (const type of before) use(type, new FakeElement('role="menu"'));

  onFocusin();

  expect(toBoard).not.toHaveBeenCalled();
});

it('with the board closed should no longer listen', () => {
  const { use, onFocusin, unmount } = open();

  unmount();
  use('pointerdown', new FakeElement('role="menu"'));
  onFocusin();

  expect(toBoard).not.toHaveBeenCalled();
});
