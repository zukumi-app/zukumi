import type { FreeColor, RichText } from '@zukumi/model';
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

it('with a mixed colour and a size of its own should give back the text as it was', () => {
  const digits = '3366cc';
  const color: FreeColor = `#${digits}`;
  const content: RichText = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Lend ' },
          {
            type: 'text',
            text: 'ladders',
            marks: [
              { type: 'color', attrs: { color } },
              { type: 'size', attrs: { share: 1.5 } },
              { type: 'link', attrs: { href: 'https://example.org/' } },
            ],
          },
        ],
      },
    ],
  };

  expect(contentOf(docFrom(content))).toEqual(content);
});
