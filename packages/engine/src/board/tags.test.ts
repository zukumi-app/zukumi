import type { Presence, PresentPerson } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { createPalette } from '../render/palette.ts';
import { ForeignTags } from './tags.ts';
import { createTestSign } from './test-support.ts';
import { readsOf } from './test-support/reads.ts';

const palette = createPalette('light');

function person(connection: string, presence: Partial<Presence>): PresentPerson {
  return {
    connection,
    account: connection,
    name: `Person ${connection}`,
    color: 'ocean',
    label: null,
    presence: { pointer: null, selection: [], writing: null, moving: null, ...presence },
  };
}

function setUp() {
  const { sign, seen } = createTestSign();
  const tags = new ForeignTags(sign);
  const names = () => seen.children.map(({ textContent }) => textContent);
  return { tags, shown: seen.children, names };
}

describe('names at objects', () => {
  it('ZUS-02 AK2: with an object selected should show the name, and nothing for others', () => {
    const { tags, names } = setUp();

    tags.update([person('b', { selection: ['x'] }), person('c', {})], palette);

    expect(names()).toEqual(['Person b']);
  });

  it('ZUS-02 AK2: with someone beginning to write should add a pencil to the name', () => {
    const { tags, shown } = setUp();
    tags.update([person('b', { selection: ['x'] })], palette);
    const before = shown[0]?.children.length;

    tags.update([person('b', { selection: ['x'], writing: 'x' })], palette);

    expect([before, shown[0]?.children.length]).toEqual([0, 1]);
  });

  it('ZUS-02 AK2: with the selection cleared should take the name away', () => {
    const { tags, names } = setUp();
    tags.update([person('b', { selection: ['x'] })], palette);

    tags.update([person('b', {})], palette);

    expect(names()).toEqual([]);
  });

  it('ZUS-02 AK2: with two people at the same object should place the names side by side', () => {
    const { tags, shown } = setUp();
    tags.update([person('b', { selection: ['x'] }), person('c', { writing: 'x' })], palette);

    tags.place(
      () => ({ x: 100, y: 50, width: 200, height: 200 }),
      (point) => point,
    );

    // Each name is 60 wide here, and 6 lie between them.
    expect(shown.map(({ style }) => style.transform)).toEqual([
      'translate(100.0px, 44.0px) translateY(-100%)',
      'translate(166.0px, 44.0px) translateY(-100%)',
    ]);
  });

  it('with the object gone should hide the name until it is back', () => {
    const { tags, shown } = setUp();
    tags.update([person('b', { selection: ['x'] })], palette);

    tags.place(
      () => null,
      (point) => point,
    );

    expect([shown[0]?.hidden, shown[0]?.style.display]).toEqual([true, 'none']);
  });
});

it('with the view moving should measure only names with another one beside them, and those once', () => {
  const { tags, shown } = setUp();
  const people = [
    person('b', { selection: ['x'] }),
    person('c', { writing: 'x' }),
    person('d', { writing: 'y' }),
  ];
  tags.update(people, palette);
  const measured = readsOf(shown, 'offsetWidth');

  for (const x of [100, 101, 102]) {
    tags.place(
      () => ({ x, y: 50, width: 200, height: 200 }),
      (point) => point,
    );
  }

  expect(measured.map(({ textContent }) => textContent)).toEqual(['Person b']);
  expect(shown[1]?.style.transform).toBe('translate(168.0px, 44.0px) translateY(-100%)');
});
