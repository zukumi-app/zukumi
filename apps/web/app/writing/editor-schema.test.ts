import { expect, it } from 'vitest';
import { contentOf, docFrom, plainContent } from './editor-schema';

it('OBJ-01 AK7: with markup in pasted text should keep it as plain characters', () => {
  const doc = docFrom(plainContent('<img src=x onerror=alert(1)>\r\n=1+1'));

  expect(contentOf(doc)).toEqual({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '<img src=x onerror=alert(1)>' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '=1+1' }] },
    ],
  });
});

it('with an empty line should keep an empty paragraph', () => {
  const doc = docFrom(plainContent('a\n\nb'));

  expect(contentOf(doc).content[1]).toEqual({ type: 'paragraph' });
});
