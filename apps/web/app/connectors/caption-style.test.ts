import {
  emptyTextField,
  placeOfCaption,
  textOf,
  type AnyInk,
  type ObjectOf,
  type RichText,
  type TextField,
} from '@zukumi/model';
import { textUpdateFrom, withLook, yjsTextMerger } from '@zukumi/model/text';
import { expect, it } from 'vitest';
import { boardObject, savedWith } from '../board/test-support';
import { wholeLookOf, withWholeLook, type Styled } from '../selection/whole-style';
import { captionLook } from './caption-bar';
import {
  hasOwnValues,
  lookOfCaption,
  withCaptionChanged,
  withCaptionsChanged,
  type OneCaptionChange,
} from './caption-style';

type Connector = ObjectOf<'connector'>;

/** A line with real texts, which can take another look. */
function lineWith(props: object, words: Readonly<Record<string, string>>): Connector {
  const line = boardObject('connector', props);
  const texts = Object.entries(words).map(([field, text]) => {
    const empty = emptyTextField(line.id);
    const content: RichText = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    };
    return [field, withUpdate(empty, textUpdateFrom(content, empty))] as const;
  });
  return { ...line, texts: Object.fromEntries(texts) };
}

const id = '00000000-0000-4000-8000-000000000001';
const added = `caption/${id}`;
const place = { at: 0.2, offset: 0 };
const line = lineWith({ [`captions/${id}`]: place, fontSize: 16 }, { text: 'Yes', [added]: 'No' });
const red = { type: 'color', color: 'brick' } as const;
const blue = { type: 'color', color: 'blue' } as const;

function withUpdate(text: TextField, update: string): TextField {
  const open = yjsTextMerger.begin().open(text);
  open.add(update);
  const result = open.finish();
  if (!result.ok) throw new Error('The text was refused');
  return result.field;
}

/** The line as the board shows it afterwards. */
function after(before: Connector, { operations }: Styled): Connector {
  return operations.reduce((shown, operation) => {
    if (operation.op === 'text') {
      const { field, update } = operation;
      const text = withUpdate(textOf(shown, field) ?? emptyTextField(shown.id), update);
      return { ...shown, texts: { ...shown.texts, [field]: text } };
    }
    const saved = operation.op === 'set' ? savedWith(shown, operation.props) : shown;
    return saved.kind === 'connector' ? saved : shown;
  }, before);
}
const changed = (before: Connector, field: string, change: OneCaptionChange): Connector =>
  after(before, withCaptionChanged(before, field, change, withLook));
const colored = (before: Connector, change: typeof red | typeof blue): Connector =>
  after(before, withWholeLook([before], change, withLook));
const colorOf = (object: Connector, field: string): AnyInk | null | undefined =>
  lookOfCaption(object, field).color;

it.each([
  ['the first text', 'text', added],
  ['a further text', added, 'text'],
])(
  'OBJ-04 AK21: with %s coloured should keep that when the line gets a colour',
  (_case, field, other) => {
    const own = changed(line, field, red);
    const both = colored(own, blue);

    expect(colorOf(own, other)).toBeNull();
    expect(colorOf(both, field)).toBe('brick');
    expect(colorOf(both, other)).toBe('blue');
    expect(wholeLookOf([both]).color).toBe('blue');
  },
);

it('OBJ-04 AK21: with a text following the line again should look like the others, in one step', () => {
  const own = changed(changed(line, 'text', red), 'text', { type: 'size', fontSize: 40 });
  const bold = after(
    own,
    withWholeLook([own], { type: 'switch', name: 'bold', isOn: true }, withLook),
  );
  const both = colored(bold, blue);

  const follow = withCaptionChanged(both, 'text', { type: 'follow' }, withLook);
  const back = after(both, follow);

  expect(follow.operations.map(({ op }) => op)).toEqual(['set', 'text']);
  expect(hasOwnValues(both, 'text')).toBe(true);
  expect(hasOwnValues(back, 'text')).toBe(false);
  expect(lookOfCaption(back, 'text')).toEqual(lookOfCaption(back, added));
  expect(lookOfCaption(back, 'text')).toMatchObject({ color: 'blue', switches: { bold: true } });
});

it('OBJ-04 AK21: with the only text following the line again should have the usual look', () => {
  const alone = lineWith({}, { text: 'Yes' });

  const back = changed(changed(alone, 'text', red), 'text', { type: 'follow' });

  expect(back.texts['text']?.content).toEqual(alone.texts['text']?.content);
  expect(back.props).toEqual(alone.props);
});

it('OBJ-04 AK21: with a size and a direction for one text should leave the line as it is', () => {
  const own = changed(changed(line, added, { type: 'size', fontSize: 40 }), added, {
    type: 'direction',
    textDirection: 'along',
  });
  const both = after(own, withCaptionsChanged(own, { fontSize: 24 }, withLook));

  expect(placeOfCaption(both.props, added)).toEqual({
    ...place,
    fontSize: 40,
    textDirection: 'along',
  });
  expect(both.props).toMatchObject({ fontSize: 24, textDirection: 'level' });
  expect(captionLook([both])).toEqual({ fontSize: 24, textDirection: 'level' });
});

it('OBJ-04 AK21: with larger words in a text should show several sizes until the line gets one', () => {
  const text = textOf(line, 'text') ?? emptyTextField(line.id);
  const { after: content }: { after: RichText } = withLook(text, { size: 2 });
  const larger = { ...line, texts: { ...line.texts, text: { ...text, content } } };

  const same = after(larger, withCaptionsChanged(larger, { fontSize: 24 }, withLook));

  expect(captionLook([larger])).toMatchObject({ fontSize: undefined });
  expect(captionLook([same])).toMatchObject({ fontSize: 24 });
});
