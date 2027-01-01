import { expect, it } from 'vitest';
import { inOneLine, isOneLine } from './one-line.ts';
import type { Mark, Paragraph, RichText } from './rich-text.ts';

const line = (text: string, more: Partial<Paragraph> = {}): Paragraph => ({
  type: 'paragraph',
  ...(text !== '' && { content: [{ type: 'text', text }] }),
  ...more,
});
const text = (...content: Paragraph[]): RichText => ({ type: 'doc', content });

it('OBJ-05 AK5: with the title of a frame or of swimlanes should be the only text of one line', () => {
  expect(isOneLine('frame', 'text')).toBe(true);
  expect(isOneLine('lanes', 'text')).toBe(true);
  expect(isOneLine('lanes', 'title/a')).toBe(false);
  expect(isOneLine('note', 'text')).toBe(false);
});

it('OBJ-05 AK5: with an older title of several lines should show every word in one line', () => {
  const list = { attrs: { list: 'number', level: 0 } } as const;

  const shown = inOneLine(
    text(line('Wood', { ...list, direction: 'ltr' }), line(''), line('Glue', list)),
  );

  expect(shown).toEqual(
    text({
      type: 'paragraph',
      direction: 'ltr',
      content: ['Wood', ' ', 'Glue'].map((words) => ({ type: 'text', text: words })),
    }),
  );
});

it('OBJ-05 AK5: with a title of one line should leave it as it is', () => {
  const title = text(line('Wood'));

  expect(inOneLine(title)).toBe(title);
  expect(inOneLine(text(line(''), line('')))).toEqual(text(line('')));
});

it('OBJ-05 AK5: with characters of another size in a title should keep only their colour', () => {
  const size = { type: 'size', attrs: { share: 2 } } as const;
  const color = { type: 'color', attrs: { color: '#1a2b3c' } } as const;
  const title = (...parts: Mark[][]): RichText =>
    text({
      type: 'paragraph',
      content: parts.map((marks) => ({
        type: 'text',
        text: 'Wood',
        ...(marks.length > 0 && { marks }),
      })),
    });

  expect(inOneLine(title([color, size], [size]))).toEqual(title([color], []));
});
