import type { Right } from '@zukumi/model';
import { expect, it } from 'vitest';
import { accessChanges } from './access-changes.ts';

const readers = (rights: Readonly<Record<string, Right>>) => new Map(Object.entries(rights));

it('BRD-04 AK2: with the same rights as before should find no change', () => {
  const same = readers({ mira: 'full', emil: 'edit' });

  expect(accessChanges(same, new Map(same))).toEqual({ gain: [], lose: [], shifts: [] });
});

it('BRD-04 AK2: with other rights should tell those who keep access from those who gain or lose it', () => {
  const before = readers({ mira: 'full', emil: 'edit', lotte: 'view' });
  const after = readers({ mira: 'full', emil: 'full', jonas: 'edit' });

  expect(accessChanges(before, after)).toEqual({
    gain: ['jonas'],
    lose: ['lotte'],
    shifts: [{ before: 'edit', after: 'full', people: ['emil'] }],
  });
});

it('BRD-04 AK2: with several people and the same change should name them together', () => {
  const before = readers({ mira: 'edit', emil: 'full', lotte: 'edit' });
  const after = readers({ mira: 'view', emil: 'view', lotte: 'view' });

  expect(accessChanges(before, after).shifts).toEqual([
    { before: 'edit', after: 'view', people: ['mira', 'lotte'] },
    { before: 'full', after: 'view', people: ['emil'] },
  ]);
});
