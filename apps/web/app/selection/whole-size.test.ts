import { emptyTextField, mindmapTopic, type BoardObject, type RichText } from '@zukumi/model';
import { contentUpdate, textUpdateFrom, withLook, yjsTextMerger } from '@zukumi/model/text';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import {
  hasWholeSize,
  mostSizeFor,
  usualSizeOf,
  wholeSizeOf,
  withSteppedSizes,
  withWholeSize,
} from './whole-size';

const wood: RichText = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Wood' }] }],
};

function withWords(object: BoardObject, ...fields: string[]): BoardObject {
  const texts = fields.map((field) => {
    const text = yjsTextMerger.begin().open(emptyTextField(object.id));
    text.add(textUpdateFrom(wood, emptyTextField(object.id)));
    const result = text.finish();
    if (!result.ok) throw new Error('The text was refused');
    return [field, result.field] as const;
  });
  return { ...object, texts: Object.fromEntries(texts) };
}

/** The object as the board shows it after the choice. */
function sized(object: BoardObject, fontSize: number | null): BoardObject {
  if (object.kind === 'note') {
    return { ...object, props: { ...object.props, fontSizeLimit: fontSize } };
  }
  const { contents } = withWholeSize([object], fontSize, { withLook });
  const texts = contents.map(({ field, after }) => {
    const before = object.texts[field] ?? emptyTextField(object.id);
    return [field, { ...before, content: after }] as const;
  });
  return { ...object, texts: { ...object.texts, ...Object.fromEntries(texts) } };
}

const card = withWords(boardObject('card', { density: 'regular' }), 'text', 'description');
const topic = withWords(boardObject('mindmap_node', { density: 'compact' }), 'text');
const note = withWords(boardObject('note', {}), 'text');

/** Every text has room for what was chosen. */
const asChosen = (): null => null;

it.each([
  ['a note', note],
  ['a card', card],
  ['a topic', topic],
])('with %s should give all its words the size, and take it away again', (_case, object) => {
  const larger = sized(object, 40);

  expect(wholeSizeOf([object], asChosen)).toBeNull();
  expect(wholeSizeOf([larger], asChosen)).toBe(40);
  expect(wholeSizeOf([sized(larger, null)], asChosen)).toBeNull();
});

it('with objects of several sizes should name none', () => {
  expect(wholeSizeOf([note, sized(card, 40)], asChosen)).toBeUndefined();
});

it('with a note should leave its text alone, because it fits itself', () => {
  expect(withWholeSize([note], 18, { withLook })).toMatchObject({
    operations: [{ op: 'set', props: { fontSizeLimit: 18 } }],
    contents: [],
  });
});

it('with a larger word in a note should show it, and take its size away', () => {
  const text = note.texts['text'] ?? emptyTextField(note.id);
  const { after: content } = withLook(text, { size: 2 });
  const larger = { ...note, texts: { text: { ...text, content } } };

  expect(wholeSizeOf([larger], () => 20)).toBe(40);
  expect(withWholeSize([larger], 18, { withLook }).contents).toMatchObject([
    { after: text.content },
  ]);
});

it('with a text too long for the chosen size should name the size it really has', () => {
  expect(wholeSizeOf([sized(note, 40)], () => 28)).toBe(28);
});

it('with a note that fits itself should name no size, whatever it has found', () => {
  expect(wholeSizeOf([note], () => 28)).toBeNull();
});

it.each([
  ['a note', [note], 28],
  ['a topic', [topic], mindmapTopic.compact.fontSize],
  ['texts of several sizes', [card], undefined],
])('with %s nobody has given a size should say how large it is', (_case, objects, expected) => {
  expect(usualSizeOf(objects, () => 28)).toBe(expected);
});

it.each([
  ['a note', [note], 72],
  ['a note among cards', [card, note], 72],
  ['cards and topics', [card, topic], 400],
])('with %s should offer sizes up to what all of them can have', (_case, objects, most) => {
  expect(mostSizeFor(objects)).toBe(most);
});

it.each([
  ['notes and cards', [note, card], true],
  ['nothing written yet', [boardObject('card', {})], false],
  ['something whose size is a property', [note, boardObject('shape', {})], false],
  ['nothing selected', [], false],
])('with %s should say whether there is a size to choose', (_case, objects, expected) => {
  expect(hasWholeSize(objects)).toBe(expected);
});

it('with notes and topics should take each to its next size', () => {
  const step = { by: 1, shownSize: () => 20 } as const;
  const { operations, contents } = withSteppedSizes([note, topic], step, { contentUpdate });

  expect(operations).toMatchObject([
    { op: 'set', props: { fontSizeLimit: 26 } },
    { op: 'text', field: 'text' },
  ]);
  expect(contents[0]?.after.content[0]?.content?.[0]?.marks).toMatchObject([{ type: 'size' }]);
});
