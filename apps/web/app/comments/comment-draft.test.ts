import { expect, it, vi } from 'vitest';
import {
  askedName,
  bodyOf,
  caretOf,
  changeText,
  draftOf,
  emptyDraft,
  insertMention,
  isAtName,
  nameMatcher,
  restAfter,
  type CommentDraft,
} from './comment-draft';

const mira = { id: 'mira', name: 'Mira' };

/** "Hello @Mira " with the caret behind it. */
function greeting(): CommentDraft {
  const typed = changeText(emptyDraft, 'Hello @mi', 9);
  return insertMention(typed, { start: 6, query: 'mi' }, mira).draft;
}

it.each([
  ['"@" at the beginning', '@', { start: 0, query: '' }],
  ['"@" after a word', 'Hello @mi', { start: 6, query: 'mi' }],
  ['a first and a last name', '@Mira Bei', { start: 0, query: 'Mira Bei' }],
  ['an address', 'mira@example', null],
  ['a line break in between', '@Mira\nand', null],
])('ZUS-08 AK1: with %s should ask for the right name', (_case, text, asked) => {
  expect(askedName({ text, mentions: [] }, text.length)).toEqual(asked);
});

it.each([
  ['behind the last letter', 10, true],
  ['between the letters', 8, true],
  ['right behind "@"', 7, true],
  ['before "@"', 6, false],
  ['at the beginning', 0, false],
  ['further on', 11, false],
])(
  'ZUS-08 AK1: with the caret %s should know whether the name is meant',
  (_case, caret, isThere) => {
    expect(isAtName({ start: 6, query: 'mir' }, caret)).toBe(isThere);
  },
);

it.each([
  ['nothing marked', 9, 9, true],
  ['what follows the name marked', 9, 14, false],
  ['a letter of the name marked', 8, 9, false],
])(
  'ZUS-08 AK1: with %s should know whether somebody is typing a name',
  (_case, selectionStart, selectionEnd, isTyping) => {
    const draft: CommentDraft = { text: 'Hello @mi there', mentions: [] };

    const caret = caretOf({ selectionStart, selectionEnd });

    expect(isAtName({ start: 6, query: 'mi' }, caret)).toBe(isTyping);
    expect(askedName(draft, caret) !== null).toBe(isTyping);
  },
);

it('ZUS-08 AK1: with a name already chosen should not ask for it again', () => {
  const draft = greeting();

  expect(askedName(draft, draft.text.length)).toBeNull();
});

it('ZUS-08 AK1: with a name in what was added should still know whom it means', () => {
  const sent: CommentDraft = { text: 'Hello', mentions: [] };

  const rest = restAfter(sent, greeting());

  expect(bodyOf(rest)).toContainEqual({ type: 'mention', person: 'mira' });
  expect(rest.text).toBe('@Mira ');
});

it('ZUS-08 AK1: with a person chosen should save the person and not the name', () => {
  const draft = changeText(greeting(), 'Hello @Mira please look', 23);

  expect(bodyOf(draft)).toEqual([
    { type: 'text', text: 'Hello ' },
    { type: 'mention', person: 'mira' },
    { type: 'text', text: ' please look' },
  ]);
});

it('with something typed before a mention should move it along', () => {
  const draft = changeText(greeting(), 'Oh, Hello @Mira ', 4);

  expect(bodyOf(draft)).toEqual([
    { type: 'text', text: 'Oh, Hello ' },
    { type: 'mention', person: 'mira' },
  ]);
});

it('with equal characters around the caret should keep the mention', () => {
  const draft = changeText(greeting(), 'Hello @@Mira ', 7);

  expect(bodyOf(draft)).toContainEqual({ type: 'mention', person: 'mira' });
});

it('with a letter of the name removed should turn it into plain text', () => {
  const draft = changeText(greeting(), 'Hello @Mir ', 10);

  expect(bodyOf(draft)).toEqual([{ type: 'text', text: 'Hello @Mir' }]);
});

it('with two mentions and the first removed should keep the second', () => {
  const both = insertMention(
    changeText(greeting(), 'Hello @Mira @', 13),
    { start: 12, query: '' },
    { id: 'jonas', name: 'Jonas' },
  ).draft;

  const draft = changeText(both, 'Hello @Jonas ', 6);

  expect(bodyOf(draft)).toEqual([
    { type: 'text', text: 'Hello ' },
    { type: 'mention', person: 'jonas' },
  ]);
});

it.each(['', '  \n '])('with only "%s" should have nothing to save', (text) => {
  expect(bodyOf({ text, mentions: [] })).toBeNull();
});

it('with pasted control characters should save spaces, but keep the lines', () => {
  expect(bodyOf({ text: 'One\ttwo\r\nthree\u0007', mentions: [] })).toEqual([
    { type: 'text', text: 'One two\nthree' },
  ]);
});

it('ZUS-07 AK3: with a saved comment should be the same after opening it again', () => {
  const body = bodyOf(greeting()) ?? [];

  const draft = draftOf(body, () => 'Mira');

  expect(draft.text).toBe('Hello @Mira');
  expect(bodyOf(draft)).toEqual(body);
});

it.each([
  ['Mira Beispiel', 'mi', true],
  ['Mira Beispiel', 'bei', true],
  ['Mira Beispiel', 'mira b', true],
  ['Zoë Muster', 'zoe', true],
  ['Mira Beispiel', 'ira', false],
])('ZUS-08 AK1: with %s and "%s" should match: %s', (name, query, isMatch) => {
  expect(nameMatcher(query)(name)).toBe(isMatch);
});

it('ZUS-08 AK1: with several names to compare should prepare the query only once', () => {
  const normalize = vi.spyOn(String.prototype, 'normalize');

  const matching = ['Zoë', 'Mira', 'Paul'].filter(nameMatcher('zo'));
  const prepared = normalize.mock.contexts.filter((text) => text === 'zo');
  normalize.mockRestore();

  expect(matching).toEqual(['Zoë']);
  expect(prepared).toHaveLength(1);
});

it('ZUS-08 AK1: with a text longer than any name should find nobody without preparing it', () => {
  const normalize = vi.spyOn(String.prototype, 'normalize');

  const isMatch = nameMatcher('x'.repeat(501))('x'.repeat(501));
  const calls = normalize.mock.calls.length;
  normalize.mockRestore();

  expect([isMatch, calls]).toEqual([false, 0]);
});

it('ZUS-08 AK1: with the longest name and its accents written separately should still match', () => {
  const name = 'ệ'.repeat(100);

  expect(nameMatcher(name.normalize('NFD'))(name)).toBe(true);
});
