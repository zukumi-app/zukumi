import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { keepComposingKeys } from './input-method';
import { FakeKey } from './test-support/fake-key';

class Field extends EventTarget {}

const enter = ({ isComposing = false, keyCode = 13 } = {}): Event =>
  Object.assign(new FakeKey('keydown', { key: 'Enter', isComposing }), { keyCode });

beforeEach(() => {
  vi.stubGlobal('HTMLInputElement', Field);
  vi.stubGlobal('HTMLTextAreaElement', Field);
  vi.stubGlobal('KeyboardEvent', FakeKey);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function isHeard(target: EventTarget, key: Event): boolean {
  const listener = vi.fn<() => void>();
  keepComposingKeys(target);
  target.addEventListener('keydown', listener);
  target.dispatchEvent(key);
  return listener.mock.calls.length > 0;
}

it.each([
  ['a composition going on', { isComposing: true }],
  ['a composition ended by this key', { keyCode: 229 }],
])('SPR-06: with %s should keep Enter from the page', (_case, key) => {
  expect(isHeard(new Field(), enter(key))).toBe(false);
});

it('SPR-06: with no composition should let the page hear Enter', () => {
  expect(isHeard(new Field(), enter())).toBe(true);
});

it('SPR-06: with the field on the board should leave the key to it', () => {
  expect(isHeard(new EventTarget(), enter({ isComposing: true }))).toBe(true);
});
