import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { authorshipOf } from './authorship';

const nameIsKnown = () => 'Mira Sand';
const nameIsHidden = () => null;

it('ZUS-11 AK3: with a note written without a name should say that nobody knows the author', () => {
  const anonymous = boardObject('note', { author: null });

  expect(authorshipOf(anonymous, nameIsHidden)).toEqual({ type: 'nobody' });
});

it('ZUS-11 AK3: with the author shown on the board should name them', () => {
  const written = boardObject('note', { author: 'mira' });

  expect(authorshipOf(written, nameIsKnown)).toEqual({ type: 'named', name: 'Mira Sand' });
});

it.each([
  ['a note on a board without names', boardObject('note', { author: 'mira' }), nameIsHidden],
  ['a note from a file', boardObject('note', { author: null, imported: true }), nameIsHidden],
  ['something that has no author', boardObject('shape'), nameIsKnown],
])('ZUS-11 AK3: with %s should claim nothing', (_case, object, authorOf) => {
  expect(authorshipOf(object, authorOf)).toEqual({ type: 'unsaid' });
});
