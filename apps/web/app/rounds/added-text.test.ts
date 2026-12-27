import type { RichText } from '@zukumi/model';
import { expect, it } from 'vitest';
import { addedText } from './added-text';

function richText(...lines: string[]): RichText {
  return {
    type: 'doc',
    content: lines.map((text) =>
      text === ''
        ? { type: 'paragraph' }
        : { type: 'paragraph', content: [{ type: 'text', text }] },
    ),
  };
}

it('with text typed at the end should return only that', () => {
  expect(addedText(richText('open'), richText('open and more'))).toEqual(richText('and more'));
});

it('with several lines typed at the end should keep them apart', () => {
  const typed = richText('open', 'one', '', 'two');

  expect(addedText(richText('open'), typed)).toEqual(richText('one', '', 'two'));
});

it('with a change in the middle should return everything', () => {
  expect(addedText(richText('open'), richText('changed'))).toEqual(richText('changed'));
});

it('with nothing but spaces added should return nothing', () => {
  expect(addedText(richText('open'), richText('open  '))).toBeNull();
});

it('with nothing saved before should return everything', () => {
  expect(addedText(undefined, richText('all'))).toEqual(richText('all'));
});
