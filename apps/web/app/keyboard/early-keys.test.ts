import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listenForEarlyKeys, type EarlyKeys } from './early-keys';

class FakeKey extends Event {
  readonly key: string;
  readonly code: string;
  readonly repeat: boolean;
  readonly isComposing: boolean;
  readonly shiftKey = false;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly #isAltGraph: boolean;

  constructor(type: string, init: Partial<KeyboardEvent> & { isAltGraph?: boolean }) {
    super(type, { cancelable: true });
    this.key = init.key ?? '';
    this.code = init.code ?? `Key${this.key.toUpperCase()}`;
    this.repeat = init.repeat ?? false;
    this.isComposing = init.isComposing ?? false;
    this.ctrlKey = init.ctrlKey ?? false;
    this.metaKey = init.metaKey ?? false;
    this.altKey = init.altKey ?? false;
    this.#isAltGraph = init.isAltGraph ?? false;
  }

  getModifierState(name: string): boolean {
    return name === 'AltGraph' && this.#isAltGraph;
  }
}

/** Whatever has the focus and hears the keys given to it. */
class FakeTarget extends EventTarget {
  readonly heard: string[] = [];
  readonly isField: boolean;

  constructor(isField: boolean) {
    super();
    this.isField = isField;
    for (const type of ['keydown', 'keyup']) {
      this.addEventListener(type, (event) => {
        this.heard.push(`${type} ${(event as KeyboardEvent).key}`);
      });
    }
  }

  matches(): boolean {
    return this.isField;
  }
}

const execCommand = vi.fn();
let page: { activeElement: FakeTarget; execCommand: typeof execCommand };
let isFree: boolean;
let keys: EarlyKeys;

function listen(isMac = false): void {
  keys = listenForEarlyKeys({ isMac, isFree: () => isFree });
}

beforeEach(() => {
  isFree = true;
  page = { activeElement: new FakeTarget(false), execCommand };
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', page);
  vi.stubGlobal('KeyboardEvent', FakeKey);
  listen();
});

afterEach(() => {
  keys.close();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

type Press = ConstructorParameters<typeof FakeKey>[1];

/** Says whether the key has been kept from everything else on the page. */
function down(press: Press): boolean {
  return !window.dispatchEvent(new FakeKey('keydown', press));
}

function type(...pressed: string[]): void {
  for (const key of pressed) {
    down({ key });
    window.dispatchEvent(new FakeKey('keyup', { key }));
  }
}

it('BRD-03 AK1: with characters typed should know the text and what has been corrected in it', () => {
  type('L', 'e', 'e', 'Backspace', 'i', ' ', '😀', 'Backspace', 'Enter', 'x');

  expect(keys.text).toBe('Lei \nx');
});

it('BRD-03 AK1: with a field in focus by then should write everything there in its order', async () => {
  type('a', 'Enter', 'b', 'Backspace');
  page.activeElement = new FakeTarget(true);

  await keys.replay();

  expect(execCommand.mock.calls).toEqual([
    ['insertText', false, 'a'],
    ['insertText', false, '\n'],
    ['insertText', false, 'b'],
    ['delete'],
  ]);
});

it('BRD-03 AK1: with a field that takes a key itself should not write it as well', async () => {
  type('a', 'Enter');
  page.activeElement = new FakeTarget(true);
  page.activeElement.addEventListener('keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Enter') event.preventDefault();
  });

  await keys.replay();

  expect(execCommand.mock.calls).toEqual([['insertText', false, 'a']]);
});

it('ZFL-12 AK1: with no field in focus should give the keys to the board as shortcuts, each once', async () => {
  type('n', 'r');

  await keys.replay();
  await keys.replay();

  expect(page.activeElement.heard).toEqual(['keydown n', 'keyup n', 'keydown r', 'keyup r']);
  expect(execCommand).not.toHaveBeenCalled();
});

it('ZFL-12 AK1: with a shortcut that opens a field should write the rest in there', async () => {
  const field = new FakeTarget(true);
  type('/', 'a');
  page.activeElement.addEventListener('keyup', () => {
    page.activeElement = field;
  });

  await keys.replay();

  expect(execCommand.mock.calls).toEqual([['insertText', false, 'a']]);
});

it('BRD-03 AK1: with the board ready should leave all further keys alone', async () => {
  await keys.replay();

  expect(down({ key: 'a' })).toBe(false);
});

it.each([
  { name: 'a shortcut with Control', press: { key: 's', ctrlKey: true } },
  { name: 'a shortcut with Command', press: { key: 's', metaKey: true } },
  { name: 'a menu of Windows', press: { key: 'f', altKey: true } },
  { name: 'a key for the view', press: { key: '1', code: 'Digit1', altKey: true } },
  { name: 'Tab', press: { key: 'Tab' } },
  { name: 'Escape', press: { key: 'Escape' } },
  { name: 'Enter without a text', press: { key: 'Enter' } },
  { name: 'Backspace without a text', press: { key: 'Backspace' } },
  { name: 'an input method at work', press: { key: 'a', isComposing: true } },
  { name: 'a key held since the page before', press: { key: 'a', repeat: true } },
])('BRD-03 AK1: with $name should leave the key alone', ({ press }) => {
  expect(down(press)).toBe(false);
  expect(keys.text).toBe('');
});

it('BRD-03 AK1: with a key held down should write its character again and again', () => {
  down({ key: 'a' });
  down({ key: 'a', repeat: true });

  expect(keys.text).toBe('aa');
});

it('ZFL-12 AK2: with characters that need Alt should keep them', () => {
  down({ key: '@', ctrlKey: true, altKey: true, isAltGraph: true });
  keys.close();
  expect(keys.text).toBe('');

  listen(true);
  down({ key: '@', code: 'KeyL', altKey: true });

  expect(keys.text).toBe('@');
});

it('BRD-03 AK1: with a field, a button or a dialog in use should keep nothing', () => {
  isFree = false;

  expect(down({ key: 'a' })).toBe(false);
  expect(keys.text).toBe('');
});

it('ZFL-10: with one key and then the pointer should choose the tool at once', () => {
  type('n');

  window.dispatchEvent(new Event('pointerdown'));

  expect(page.activeElement.heard).toEqual(['keydown n', 'keyup n']);
  expect(keys.text).toBe('');
});

it('BRD-03 AK1: with a word and then the pointer should keep the word', () => {
  type('h', 'i');

  window.dispatchEvent(new Event('pointerdown'));

  expect(page.activeElement.heard).toEqual([]);
  expect(keys.text).toBe('hi');
});

it('BRD-03 AK1: with the page left should forget everything and stop listening', async () => {
  type('a');

  keys.close();
  await keys.replay();

  expect(page.activeElement.heard).toEqual([]);
  expect(down({ key: 'b' })).toBe(false);
});

it('BRD-03 AK1: with the board not opening should forget what was typed, but go on listening', () => {
  type('a');

  keys.clear();
  type('b');

  expect(keys.text).toBe('b');
});
