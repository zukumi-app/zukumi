import { beforeEach, expect, it, vi } from 'vitest';
import { usePersonName, useShortName } from './use-person-name';

beforeEach(() => {
  vi.stubGlobal(
    'useText',
    () =>
      (key: string, values: Record<string, string> = {}) =>
        [key, ...Object.values(values)].join(' '),
  );
  return () => {
    vi.unstubAllGlobals();
  };
});

it('ZUG-06: with a guest should mark the name, so that nobody takes them for a member', () => {
  const nameOf = usePersonName();

  expect(nameOf({ name: 'Mira Sandhoff', label: 'guest' })).toBe('guest.named Mira Sandhoff');
});

it('with a member should show the plain name', () => {
  const nameOf = usePersonName();

  expect(nameOf({ name: 'Mira Sandhoff', label: null })).toBe('Mira Sandhoff');
});

it('SPR-04 AK1, VWC-04 AK1: with a member whose account is deleted should say so', () => {
  const nameOf = usePersonName();

  expect(nameOf({ name: null, label: 'former_member' })).toBe('people.formerMember');
});

it('with a former guest whose name is no longer kept should not leave a gap', () => {
  const nameOf = usePersonName();

  expect(nameOf({ name: null, label: 'former_guest' })).toBe('guest.unnamed');
});

it('ZUG-06, NOT-08 AK4: with a guest should keep the mark when the name is short', () => {
  const nameOf = useShortName();

  expect(nameOf({ name: 'Pia Lindgren', label: 'guest' }, [])).toBe('guest.named Pia');
});

it('NOT-08 AK4: with a member whose account is deleted should not cut the words that say so', () => {
  const nameOf = useShortName();

  expect(nameOf({ name: null, label: 'former_member' }, [])).toBe('people.formerMember');
});

it('NOT-08 AK4: with somebody of the same first name on the board should tell both apart', () => {
  const nameOf = useShortName();
  const others = [
    { name: 'Mira Sandhoff', label: null },
    { name: 'Mira Perlich', label: null },
    { name: null, label: 'former_member' as const },
  ];

  const short = nameOf({ name: 'Mira Sandhoff', label: null }, others);

  expect(short).not.toBe('Mira');
  expect(short).toMatch(/^Mira /);
});
