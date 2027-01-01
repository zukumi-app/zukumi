import { expect, it } from 'vitest';
import { plainParagraph } from '../text/index.ts';
import { testObject } from '../test-support.ts';
import { partsShown } from './board-mirror.ts';

const parts = [{ type: 'words', level: 1, paragraphs: [plainParagraph('Party')] }] as const;
const markdown = testObject('a', 'text', { readAs: 'markdown' });

it('with a text whose signs have a meaning should tell its parts', () => {
  expect(partsShown(markdown, new Map([['a', { parts }]]))).toBe(parts);
});

it.each([
  ['with other characters by now', markdown, new Map([['a', { parts, isOutdated: true }]])],
  ['that nobody has read yet', markdown, new Map()],
  ['that is plain again', testObject('a', 'text'), new Map([['a', { parts }]])],
])('with a text %s should tell no parts, as people see its characters', (_, text, readings) => {
  expect(partsShown(text, readings)).toBeNull();
});
