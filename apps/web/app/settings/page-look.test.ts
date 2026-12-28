import { completePreferences } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { lookOfPage } from './page-look';

it.each([
  ['nobody signed in', undefined, ''],
  ['nothing chosen', {}, ''],
  ['larger text', { largerText: true }, 'larger-text'],
  [
    'everything',
    { largerText: true, strongerContrast: true, largerTargets: true },
    'larger-text stronger-contrast larger-targets',
  ],
])('BAR-09 AK2: with %s should name the classes of the page', (_case, chosen, expected) => {
  expect(
    lookOfPage(chosen === undefined ? undefined : { ...completePreferences(), ...chosen }),
  ).toBe(expected);
});
