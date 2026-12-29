import { beforeEach, expect, it, vi } from 'vitest';
import {
  forgetSentence,
  keepSentence,
  newSentence,
  readSentence,
  unfinishedSentence,
  type KeptSentence,
} from './kept-sentence';

const person = crypto.randomUUID();
const board = { id: crypto.randomUUID(), name: 'Untitled board' };

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  return () => {
    vi.unstubAllGlobals();
  };
});

function keep(change: Partial<KeptSentence>): KeptSentence {
  const sentence = { ...newSentence(), text: 'Party', ...change };
  keepSentence(person, sentence);
  return sentence;
}

it('Q-08: with a reload before the board is there should go on with the same attempt', () => {
  const sentence = keep({ anchor: 2, head: 2 });

  expect(unfinishedSentence(person, [])).toEqual(sentence);
});

it('Q-08: with a reload before the answer about the board should go on although it is in the list', () => {
  const sentence = keep({});

  expect(unfinishedSentence(person, [board.id])).toEqual(sentence);
});

it('Q-08: with its board in the list should leave the text to that board', () => {
  keep({ board });

  expect(unfinishedSentence(person, [board.id])).toBeNull();
});

it('Q-08: with its board gone should ask for another one', () => {
  const { key } = keep({ board });

  const unfinished = unfinishedSentence(person, []);

  expect(unfinished).toMatchObject({ text: 'Party', board: null });
  expect(unfinished?.key).not.toBe(key);
});

it.each([
  ['nothing but spaces', { text: ' \n' }],
  ['the text on the board already', { note: crypto.randomUUID() }],
])('with %s should begin anew', (_name, change) => {
  keep(change);

  expect(unfinishedSentence(person, [])).toBeNull();
});

it('with somebody else signed in should not show them the text', () => {
  keep({});

  expect(readSentence(crypto.randomUUID())).toBeNull();
});

it('with something else in the storage should begin anew', () => {
  sessionStorage.setItem(`zukumi-first-sentence/${person}`, '{');

  expect(readSentence(person)).toBeNull();
});

it('with a text taken over should forget it', () => {
  keep({});

  forgetSentence(person);

  expect(readSentence(person)).toBeNull();
});
