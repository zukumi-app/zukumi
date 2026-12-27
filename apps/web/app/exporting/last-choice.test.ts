import { expect, it } from 'vitest';
import {
  lastChoice,
  lastPrint,
  rememberChoice,
  rememberPrint,
  type Choice,
  type PrintChoice,
} from './last-choice';

const choice: Choice = {
  format: 'png',
  part: 'frames',
  look: { scale: 3, scheme: 'dark', background: false, notePaper: 'raised' },
};

function storageWith(stored: string | null = null) {
  let content = stored;
  return {
    getItem: () => content,
    setItem: (_key: string, value: string) => {
      content = value;
    },
  };
}

it('SVE-05 AK5: with a choice made before should offer it again', () => {
  const storage = storageWith();

  rememberChoice(storage, choice);

  expect(lastChoice(storage)).toEqual(choice);
});

it('SVE-09 AK3: with something printed before should offer the same paper again', () => {
  const storage = storageWith();
  const print: PrintChoice = { paper: 'a3', isSpread: true, part: 'board', look: choice.look };

  rememberPrint(storage, print);

  expect(lastPrint(storage)).toEqual(print);
});

it.each([
  ['nothing stored', null],
  ['something that is not JSON', '{'],
  ['a format that does not exist', JSON.stringify({ ...choice, format: 'gif' })],
  ['a part missing', JSON.stringify({ format: 'png' })],
])('SVE-05 AK5: with %s should begin afresh', (_case, stored) => {
  expect(lastChoice(storageWith(stored))).toBeNull();
});
