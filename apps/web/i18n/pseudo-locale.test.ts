import { expect, it } from 'vitest';
import { pseudoLocalize } from './pseudo-locale.ts';

it('SPR-06 AK2: with nested messages should lengthen every text by at least 40 %', () => {
  const messages = pseudoLocalize({ home: { title: 'Everything here' } });

  expect(messages).toEqual({ home: { title: 'Évérýthîñg héré~~~~~~' } });
});

it('SPR-06 AK2: with placeholders and plural forms should keep both intact', () => {
  const messages = pseudoLocalize({ notes: '{count} note | {count} notes' });

  expect(messages).toEqual({ notes: '{count} ñöté~~~~~ | {count} ñötéš~~~~~~' });
});

it('SPR-06 AK1: with a short word should make it twice as long', () => {
  const messages = pseudoLocalize({ close: 'Close' });

  expect(messages).toEqual({ close: 'Çlöšé~~~~~' });
});

it('SPR-06 AK1: with a long text should leave places where the added length can break', () => {
  const messages = pseudoLocalize({ hint: 'a'.repeat(50) });

  expect(messages['hint']).toMatch(/~{10} ~{10}$/);
});
