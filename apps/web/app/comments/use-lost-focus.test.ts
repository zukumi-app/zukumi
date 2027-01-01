import { beforeEach, expect, it, vi } from 'vitest';
import { FocusTrail } from './use-lost-focus';

/** An element within others, each named by what a selector looks for. */
class FakeElement {
  readonly #within: readonly string[];
  constructor(...within: string[]) {
    this.#within = within;
  }
  closest(selector: string): FakeElement | null {
    return this.#within.some((name) => selector.includes(name)) ? this : null;
  }
}

const body = new FakeElement();
const card = {
  contains: (other: unknown) => other instanceof FakeElement && other.closest('card') !== null,
};
const field = new FakeElement('card');
const menu = new FakeElement('role="menu"');
const canvas = new FakeElement('canvas');

beforeEach(() => {
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('document', { body });
  return () => {
    vi.unstubAllGlobals();
  };
});

it.each([
  ['the card just opened', [], true],
  ['a field of the card closed', [field], true],
  ['the comment removed from its menu', [field, menu], true],
  ['the canvas pressed', [field, canvas], false],
  ['the canvas pressed and the card used again', [canvas, field], true],
])('ZUS-07 AK3: with %s should know whose keys are left', (_case, places, isLost) => {
  const trail = new FocusTrail(() => card);

  for (const place of places) trail.goTo(place);

  expect(trail.hasLost(null)).toBe(isLost);
});

it('ZUS-07 AK3: with the focus on an element should take no key away', () => {
  const trail = new FocusTrail(() => card);

  expect(trail.hasLost(field)).toBe(false);
});
