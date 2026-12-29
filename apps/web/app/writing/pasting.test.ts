import type { ParagraphAttrs, RichText } from '@zukumi/model';
import { EditorState, TextSelection } from 'prosemirror-state';
import { expect, it } from 'vitest';
import { contentOf, docFrom } from './editor-schema';
import { pasted, type Pasted } from './pasting';

const bullet: ParagraphAttrs = { list: 'bullet', level: 0 };
const check = (checked: boolean): ParagraphAttrs => ({ list: 'check', level: 0, checked });
const bold = { type: 'bold' as const };

const line = (text: string, attrs?: ParagraphAttrs): RichText['content'][number] => ({
  type: 'paragraph',
  ...(attrs !== undefined && { attrs }),
  ...(text !== '' && { content: [{ type: 'text', text }] }),
});
const docOf = (...content: RichText['content']): RichText => ({ type: 'doc', content });
const plain = (text: string): Pasted => ({ plain: text, formatted: null });
const formatted = (...content: RichText['content']): Pasted => ({
  plain: 'plain',
  formatted: docOf(...content),
});

function after(content: RichText, [from, to = from]: [number, number?], given: Pasted): RichText {
  const doc = docFrom(content);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, from, to) });
  const transaction = pasted(state, given);
  return transaction === null ? content : contentOf(state.apply(transaction).doc);
}

it('OBJ-01 AK6: with a list pasted into an empty line should become that list', () => {
  const given = formatted(line('one', bullet), line('two', check(true)), line('three'));

  expect(after(docOf(line('')), [1], given)).toEqual(
    docOf(line('one', bullet), line('two', check(true)), line('three')),
  );
});

it('OBJ-01 AK6: with a list pasted into a line of text should leave that line as it is', () => {
  const given = formatted(line('one', bullet), line('two', bullet));

  expect(after(docOf(line('ab')), [2], given)).toEqual(docOf(line('aone'), line('twob', bullet)));
});

it('with plain lines pasted into a list should make items of them, not ticked yet', () => {
  expect(after(docOf(line('a', check(true))), [2], plain('b\nc'))).toEqual(
    docOf(line('ab', check(true)), line('c', check(false))),
  );
});

it('with plain text pasted into bold text should be bold, too', () => {
  const text = docOf({ type: 'paragraph', content: [{ type: 'text', text: 'ab', marks: [bold] }] });

  expect(after(text, [2], plain('\tc'))).toEqual(
    docOf({ type: 'paragraph', content: [{ type: 'text', text: 'a cb', marks: [bold] }] }),
  );
});

it('OBJ-01 AK3: with an address pasted onto marked words should link the words', () => {
  const link = { type: 'link' as const, attrs: { href: 'https://example.org' } };

  expect(after(docOf(line('see here')), [5, 9], plain('https://example.org\n'))).toEqual(
    docOf({
      type: 'paragraph',
      content: [
        { type: 'text', text: 'see ' },
        { type: 'text', text: 'here', marks: [link] },
      ],
    }),
  );
});

it('OBJ-01 AK7: with an address that could run code should insert it as plain characters', () => {
  expect(after(docOf(line('')), [1], plain('javascript:alert(1)'))).toEqual(
    docOf(line('javascript:alert(1)')),
  );
});

it('with nothing on the clipboard should change nothing', () => {
  expect(after(docOf(line('a')), [1], plain(''))).toEqual(docOf(line('a')));
});

it('OBJ-01 AK6: with a line break marked should put the pasted text in its place', () => {
  expect(after(docOf(line('one'), line('two')), [4, 6], plain('x\ny'))).toEqual(
    docOf(line('onex'), line('ytwo')),
  );
});

it('OBJ-01 AK6: with formatting that shows nothing should paste the plain text instead', () => {
  const given = { plain: 'words', formatted: docOf(line('')) };

  expect(after(docOf(line('one')), [1, 4], given)).toEqual(docOf(line('words')));
  expect(after(docOf(line('one')), [1, 4], { ...given, plain: '' })).toEqual(docOf(line('one')));
});

it.each([
  ['behind', 'https://one.example', 'https://two.example'],
  ['ahead of', 'https://two.example', 'https://one.example'],
])(
  'OBJ-01 AK3: with an address pasted right %s a link should keep both links',
  (_, first, second) => {
    const linked = (href: string) => ({
      type: 'text' as const,
      text: href,
      marks: [{ type: 'link' as const, attrs: { href } }],
    });
    const before = 'https://one.example';
    const at = first === before ? before.length + 1 : 1;
    const text = docOf({ type: 'paragraph', content: [linked(before)] });

    expect(after(text, [at], plain('https://two.example'))).toEqual(
      docOf({ type: 'paragraph', content: [linked(first), linked(second)] }),
    );
  },
);

it('with a chosen direction pasted should keep it, unless the line has words of its own', () => {
  const given = formatted(
    { ...line('one'), direction: 'rtl' },
    { ...line('two'), direction: 'rtl' },
  );
  const directionsOf = ({ content }: RichText) => content.map(({ direction }) => direction);

  expect(directionsOf(after(docOf(line('')), [1], given))).toEqual(['rtl', 'rtl']);
  expect(directionsOf(after(docOf(line('ab')), [2], given))).toEqual([undefined, 'rtl']);
});
