import { emptyTextField, type BoardObject, type RichText } from '@zukumi/model';
import * as textFormat from '@zukumi/model/text';
import { expect, it, vi } from 'vitest';
import { boardObject, savedWith, viewOf } from '../board/test-support';
import type { WordLookChange } from './text-style';
import { sharedStyle } from './shared-style';
import {
  hasOpenColor,
  hasWords,
  styleWhole,
  wholeLookOf,
  withWholeLook,
  withWholeStyle,
} from './whole-style';

const { textUpdateFrom, withLook, yjsTextMerger } = textFormat;
const wood: RichText = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Wood' }] }],
};
const row = '00000000-0000-4000-8000-000000000001';
const column = '00000000-0000-4000-8000-000000000002';
const lane = '00000000-0000-4000-8000-000000000003';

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
function styled(object: BoardObject, change: WordLookChange): BoardObject {
  const { operations, contents } = withWholeLook([object], change, withLook);
  const after = operations
    .filter((operation) => operation.op === 'set')
    .reduce((before, { props }) => savedWith(before, props), object);
  const texts = contents.map(({ field, after: content }) => {
    const before = object.texts[field] ?? emptyTextField(object.id);
    return [field, { ...before, content }] as const;
  });
  return { ...after, texts: { ...after.texts, ...Object.fromEntries(texts) } };
}

const bold = { type: 'switch', name: 'bold', isOn: true } as const;

const card = withWords(boardObject('card', { density: 'regular' }), 'text', 'description');
const topic = withWords(boardObject('mindmap_node', { density: 'compact' }), 'text');
const note = withWords(boardObject('note', {}), 'text');
const plain = withWords(boardObject('text', { fontSize: 20 }), 'text');
const shape = withWords(boardObject('shape', { fontSize: 18 }), 'text');
const connector = withWords(boardObject('connector', {}), 'text');
const frame = withWords(boardObject('frame', {}), 'text');
const lanes = withWords(boardObject('lanes', {}), 'text', `title/${lane}`);
const table = withWords(
  boardObject('table', {
    [`rows/${row}`]: { rank: 'V00000', height: 48 },
    [`columns/${column}`]: { rank: 'V00000', width: 90 },
  }),
  `cell/${row}/${column}`,
);

const everyKind: [string, BoardObject][] = [
  ['a note', note],
  ['a card', card],
  ['a topic', topic],
  ['a text', plain],
  ['a shape', shape],
  ['a connector', connector],
  ['a frame', frame],
  ['swimlanes', lanes],
  ['a table', table],
];

it.each(everyKind)('with %s should make all its words bold, and take it back', (_case, object) => {
  const after = styled(object, bold);

  expect(wholeLookOf([object]).switches.bold).toBe(false);
  expect(wholeLookOf([after]).switches).toMatchObject({ bold: true, italic: false });
  expect(wholeLookOf([styled(after, { ...bold, isOn: false })]).switches.bold).toBe(false);
});

it.each(everyKind)('with %s should colour all its words, and take it back', (_case, object) => {
  const after = styled(object, { type: 'color', color: 'blue' });

  expect(wholeLookOf([object]).color).toBeNull();
  expect(wholeLookOf([after]).color).toBe('blue');
  expect(wholeLookOf([styled(after, { type: 'color', color: null })]).color).toBeNull();
});

it('with objects that differ should say so', () => {
  const style = wholeLookOf([styled(note, bold), styled(card, { type: 'color', color: 'blue' })]);

  expect(style.switches).toMatchObject({ bold: 'mixed', italic: false });
  expect(style.color).toBeUndefined();
});

it('with a single bold text in a card should say that only a part is bold', () => {
  const { description } = styled(card, bold).texts;
  const half = {
    ...card,
    texts: { ...card.texts, ...(description !== undefined && { description }) },
  };

  expect(wholeLookOf([half]).switches.bold).toBe('mixed');
  expect(wholeLookOf([styled(half, bold)]).switches.bold).toBe(true);
});

it('with words that look like this already should change nothing', () => {
  expect(withWholeLook([styled(note, bold)], bold, withLook).operations).toEqual([]);
});

it.each([
  ['notes and cards', [note, card], true, true],
  ['notes and shapes', [note, shape], true, true],
  ['a shape, whose bar has a colour for its text', [shape], true, false],
  ['a table', [table], true, true],
  ['nothing written yet', [boardObject('card', {})], false, true],
  ['nothing selected', [], false, true],
])('with %s should offer what the bar has nowhere else', (_case, objects, words, color) => {
  expect(hasWords(objects)).toBe(words);
  expect(hasOpenColor(objects)).toBe(color);
});

it('with a coloured text should let the new colour win everywhere, and keep it for words to come', () => {
  const partly = { ...shape, texts: styled(note, { type: 'color', color: 'brick' }).texts };

  const after = styled(partly, { type: 'color', color: 'blue' });

  expect(after.props).toMatchObject({ textColor: 'blue' });
  expect(after.texts['text']?.content).toEqual(wood);
});

it.each([
  ['a text', plain, 'color'],
  ['a shape', shape, 'textColor'],
])('with single words of %s in another look should show and replace it', (_case, object, name) => {
  const text = object.texts['text'] ?? emptyTextField(object.id);
  const { after: content } = withLook(text, { color: 'brick', size: 2 });
  const words = { ...object, texts: { text: { ...text, content } } };

  const shown = sharedStyle([words]);
  const { operations, contents } = withWholeStyle([words], { ink: 'ink', fontSize: 40 }, withLook);

  expect(shown).toMatchObject({ ink: 'brick' });
  expect(shown.fontSize).toBe((sharedStyle([object]).fontSize ?? 0) * 2);
  expect(operations[0]).toMatchObject({ op: 'set', props: { fontSize: 40 } });
  expect(operations[0]).not.toHaveProperty(`props.${name}`);
  expect(contents).toMatchObject([{ after: wood }]);
});

it('with text whose signs have a meaning should leave its look to them', () => {
  const read = withWords(boardObject('text', { readAs: 'markdown' }), 'text');

  expect(hasWords([read])).toBe(false);
  expect(withWholeLook([read], bold, withLook).operations).toEqual([]);
});

it.each([
  ['locked ones', { locked: true }, false],
  ['protected ones', { protected: true }, false],
  ['frames with hidden contents', { isVeiled: true }, true],
])('with several objects should leave out %s, in one step', async (_case, props, mayProtect) => {
  const held = withWords(boardObject('frame', props), 'text');
  const perform = vi.fn();
  const session = {
    view: viewOf(note, held, card),
    perform,
    textTools: () => Promise.resolve(textFormat),
  };

  await styleWhole(session, [note.id, held.id, card.id], bold, mayProtect);

  expect(perform).toHaveBeenCalledTimes(1);
  expect(perform.mock.calls[0]?.[0]).toMatchObject({
    operations: [{ object: note.id }, { object: card.id }, { object: card.id }],
  });
});
