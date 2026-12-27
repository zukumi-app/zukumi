import { expect, it } from 'vitest';
import {
  askedName,
  bodyOf,
  changeText,
  draftOf,
  emptyDraft,
  insertMention,
  matchesName,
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

it('ZUS-08 AK1: with a name already chosen should not ask for it again', () => {
  const draft = greeting();

  expect(askedName(draft, draft.text.length)).toBeNull();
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
  expect(matchesName(name, query)).toBe(isMatch);
});
