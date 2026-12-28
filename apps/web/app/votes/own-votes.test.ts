import type { OwnVotes } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { refusalsFor, votesFor, withVote } from './own-votes';

const rules = { perObject: 2 };

function own(changes: Partial<OwnVotes> = {}): OwnVotes {
  return { vote: 'vote', choices: [], left: 3, isDone: false, ...changes };
}

it('WRK-07 AK2: with a vote given should count it and leave one less', () => {
  expect(withVote(own(), 'note', 1, rules)).toEqual(
    own({ choices: [{ object: 'note', votes: 1 }], left: 2 }),
  );
});

it('WRK-07 AK2: with the only vote taken back should forget the object', () => {
  const before = own({ choices: [{ object: 'note', votes: 1 }], left: 2 });

  expect(withVote(before, 'note', -1, rules)).toEqual(own());
});

it('WRK-07 AK7: with the last vote given should be done', () => {
  const before = own({ choices: [{ object: 'a', votes: 2 }], left: 1 });

  expect(withVote(before, 'b', 1, rules)).toMatchObject({ left: 0, isDone: true });
});

it('WRK-07 AK7: with a vote taken back after giving all should no longer be done', () => {
  const before = own({ choices: [{ object: 'a', votes: 2 }], left: 0, isDone: true });

  expect(withVote(before, 'a', -1, rules)).toMatchObject({ left: 1, isDone: false });
});

it('WRK-07 AK7: with "done" said early should stay done after another vote', () => {
  expect(withVote(own({ isDone: true }), 'a', 1, rules)).toMatchObject({ isDone: true });
});

it.each([
  ['no votes left', own({ left: 0 }), 1, 'none_left'],
  [
    'the most votes for one note',
    own({ choices: [{ object: 'note', votes: 2 }] }),
    1,
    'object_full',
  ],
  ['nothing given to it', own(), -1, 'none_given'],
] as const)(
  'WRK-07 AK1: with %s should say why nothing changes',
  (_case, before, change, expected) => {
    expect(withVote(before, 'note', change, rules)).toBe(expected);
  },
);

it.each([
  [
    'every vote of the person',
    own({ choices: [{ object: 'a', votes: 2 }], left: 0 }),
    'none_left',
    'none_given',
  ],
  [
    'the most votes for the note',
    own({ choices: [{ object: 'note', votes: 2 }], left: 1 }),
    'object_full',
    null,
  ],
  [
    'some votes for the note',
    own({ choices: [{ object: 'note', votes: 1 }], left: 2 }),
    null,
    null,
  ],
] as const)(
  'WRK-07 AK1: with %s given should know beforehand what is not possible',
  (_case, before, give, take) => {
    expect(refusalsFor(before, 'note', rules)).toEqual({ give, take });
  },
);

it('with a note nobody has voted for should count zero', () => {
  expect(votesFor(own(), 'note')).toBe(0);
});
