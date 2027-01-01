import type { Mark, ParagraphAttrs, RichText } from '@zukumi/model';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { contentOf, docFrom } from './editor-schema';
import { ownLine } from './pasted-html';
import { clipboardSerializer, pasted, pastedAsSigns, type Pasted } from './pasting';

const bullet: ParagraphAttrs = { list: 'bullet', level: 0 };
const check = (checked: boolean): ParagraphAttrs => ({ list: 'check', level: 0, checked });
const bold = { type: 'bold' as const };
const link = { type: 'link' as const, attrs: { href: 'https://example.org' } };

const line = (text: string, attrs?: ParagraphAttrs): RichText['content'][number] => ({
  type: 'paragraph',
  ...(attrs !== undefined && { attrs }),
  ...(text !== '' && { content: [{ type: 'text', text }] }),
});
const words = (text: string, ...marks: Mark[]) => ({ type: 'text' as const, text, marks });
const docOf = (...content: RichText['content']): RichText => ({ type: 'doc', content });
const plain = (text: string): Pasted => ({ plain: text, formatted: null });
const formatted = (...content: RichText['content']): Pasted => ({
  plain: 'plain',
  formatted: docOf(...content),
});

function after(content: RichText, place: [number, number?], given: Pasted): RichText {
  return changed(content, place, (state) => pasted(state, given));
}

function changed(
  content: RichText,
  [from, to = from]: [number, number?],
  paste: (state: EditorState) => Transaction | null,
): RichText {
  const doc = docFrom(content);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, from, to) });
  const transaction = paste(state);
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

it('with a line copied should say that it comes from a text on a board', () => {
  const copied = clipboardSerializer.nodes['paragraph']?.(docFrom(docOf(line('a'))).child(0));

  expect(copied).toEqual(['p', expect.objectContaining({ [ownLine]: '' }), 0]);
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

describe('where signs have a meaning', () => {
  const asSigns = (content: RichText, place: [number, number?], given: Pasted): RichText =>
    changed(content, place, (state) => pastedAsSigns(state, given));

  it('should keep how far each line is from the side', () => {
    expect(asSigns(docOf(line('')), [1], plain('- a\n\t- b'))).toEqual(
      docOf(line('- a'), line('    - b')),
    );
  });

  it('with an address pasted onto marked words should write it in their place', () => {
    const address = 'https://example.org';

    expect(asSigns(docOf(line('see there')), [5, 10], plain(address))).toEqual(
      docOf(line(`see ${address}`)),
    );
  });

  it('should take the characters of another program and not its formatting', () => {
    const given = { plain: '# Plan', formatted: docOf(line('Plan', bullet)) };

    expect(asSigns(docOf(line('')), [1], given)).toEqual(docOf(line('# Plan')));
  });

  it('with nothing but formatting should write out its lists and where its links lead', () => {
    const item = { ...line('', bullet), content: [words('Plan', bold, link)] };
    const given = { plain: '', formatted: docOf(line('Today'), item, line('Beds', check(true))) };

    expect(asSigns(docOf(line('')), [1], given)).toEqual(
      docOf(line('Today'), line('- [Plan](https://example.org)'), line('- [x] Beds')),
    );
  });

  it('with words from another text should not lose its lists and where its links lead', () => {
    const item = { ...line('', bullet), content: [words('Shop', link)] };
    const given = { plain: 'Shop', formatted: docOf(item), isOwn: true };

    expect(asSigns(docOf(line('')), [1], given)).toEqual(
      docOf(line('- [Shop](https://example.org)')),
    );
  });

  it('with a link partly in bold should write it out once for each line', () => {
    const linked = { ...line(''), content: [words('Ber', bold, link), words('lin', link)] };
    const given = { plain: 'Berlin\nBerlin', formatted: docOf(linked, linked), isOwn: true };

    expect(asSigns(docOf(line('')), [1], given)).toEqual(
      docOf(line('[Berlin](https://example.org)'), line('[Berlin](https://example.org)')),
    );
  });

  it('with nothing to paste should change nothing', () => {
    expect(asSigns(docOf(line('a')), [2], plain(''))).toEqual(docOf(line('a')));
    expect(asSigns(docOf(line('a')), [2], { plain: '', formatted: docOf(line('')) })).toEqual(
      docOf(line('a')),
    );
  });
});
