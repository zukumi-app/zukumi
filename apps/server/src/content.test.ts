import { expect, it } from 'vitest';
import { readContent } from './content.ts';

/** The type checker would not let a language through that nobody offers. */
const readDutch = (name: string): unknown => Reflect.apply(readContent, undefined, ['nl', name]);

it('SPR-01 AK5: with content in the language should read it there', () => {
  expect(readContent('de', 'demo-board')).not.toEqual(readContent('en', 'demo-board'));
});

it('SPR-01 AK5: with content nobody has translated should read it in English', () => {
  expect(readDutch('demo-board')).toEqual(readContent('en', 'demo-board'));
});

it('SPR-01 AK5: with content that is missing in English too should fail and name the file', () => {
  expect(() => readContent('fr', 'nothing')).toThrow(/en\/nothing\.json/);
});
