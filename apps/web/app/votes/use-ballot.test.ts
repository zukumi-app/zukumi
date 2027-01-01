import type { EngineState } from '@zukumi/engine';
import type { BoardObject } from '@zukumi/model';
import type { OwnVotes, VoteInfo } from '@zukumi/model/service';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { computed, shallowRef, watch } from 'vue';
import { announcement } from '../announce/announcer';
import { ApiError } from '../api/request';
import { boardObject, calm } from '../board/test-support';
import { dismissNotices, notices } from '../notice/notices';
import { minute, openVote } from '../workshop/test-support';
import { useBallot } from './use-ballot';
import type { Voting } from './use-voting';

const bounds = { x: 10, y: 20, width: 100, height: 100 };
const objects = new Map<string, BoardObject>(
  [
    boardObject('note', { parent: 'frame' }, { id: 'inside' }),
    boardObject('note', {}, { id: 'outside' }),
    boardObject('shape', {}, { id: 'shape' }),
    boardObject('frame', {}, { id: 'frame' }),
  ].map((object) => [object.id, object]),
);
const vote = shallowRef<VoteInfo | null>(null);
const own = shallowRef<OwnVotes | null>(null);
const engineState = shallowRef<EngineState | null>(null);
const give = vi.fn<Voting['give']>();
let isWriting = false;
let isResultShown = false;

const votes = (choices: OwnVotes['choices'], left = 3): OwnVotes => ({
  ...{ vote: 'vote', choices, left, isDone: false },
});

function select(...selection: string[]): void {
  look({ selection });
}

function look(more: Partial<EngineState>): void {
  engineState.value = { ...calm, selectionBounds: bounds, ...more };
}

const open = () =>
  useBallot({
    voting: { vote, own, give },
    isResultShown: () => isResultShown,
    engineState,
    get: (id) => objects.get(id),
    isWriting: () => isWriting,
  });

type Keys = Parameters<ReturnType<typeof useBallot>['press']>[0];
const key = (name: string, more: Partial<Keys> = {}): Keys => ({
  ...{ key: name, ctrlKey: false, metaKey: false, altKey: false },
  ...more,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal('computed', computed);
  vi.stubGlobal('useProblemText', () => () => 'the usual words');
  vi.stubGlobal(
    'useText',
    () =>
      (name: string, values: Record<string, string | number> = {}) =>
        [name, ...Object.values(values)].join(' '),
  );
  vote.value = openVote(5 * minute);
  own.value = votes([]);
  isWriting = false;
  isResultShown = false;
  give.mockResolvedValue(votes([]));
  select('inside');
  return () => {
    dismissNotices();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

it.each([
  ['a note', null, 'inside', true],
  ['a shape', null, 'shape', false],
  ['a note outside of the frame it is about', 'frame', 'outside', false],
  ['a note in the frame it is about', 'frame', 'inside', true],
])('WRK-07 AK7: with %s should know whether it can get votes', (_case, frame, id, expected) => {
  vote.value = { ...openVote(5 * minute), frame };

  expect(open().canGetVotes(id)).toBe(expected);
});

it('WRK-07 AK7: with own votes for a note moved out of the frame should let them be taken back one by one', async () => {
  vote.value = { ...openVote(5 * minute), frame: 'frame', perObject: 3 };
  own.value = votes([{ object: 'outside', votes: 2 }], 1);
  select('outside');
  const ballot = open();

  await ballot.give(-1);

  expect(give).toHaveBeenCalledExactlyOnceWith('outside', -1);
  expect(ballot.canGetVotes('outside')).toBe(true);
  expect(ballot.bounds.value).toEqual(bounds);
  expect(ballot.refusals()).toEqual({ give: 'object_full', take: null });
});

it('WRK-07 AK7: with own votes for a note moved out of the frame should give it no more', async () => {
  vote.value = { ...openVote(5 * minute), frame: 'frame', perObject: 3 };
  own.value = votes([{ object: 'outside', votes: 2 }], 1);

  await open().give(1, 'outside');

  expect(give).not.toHaveBeenCalled();
  expect(announcement.value).toContain('vote.refused.object_full');
});

it('WRK-07 AK9: with somebody who does not take part should let nothing get votes', () => {
  own.value = null;

  const ballot = open();

  expect(ballot.canGetVotes('inside')).toBe(false);
  expect([ballot.bounds.value, ballot.given.value]).toEqual([null, 0]);
});

it('WRK-07 AK2: with one note selected should put the buttons there', () => {
  expect(open().bounds.value).toEqual(bounds);
});

it.each<[string, () => void]>([
  [
    'nothing selected',
    () => {
      select();
    },
  ],
  [
    'several notes selected',
    () => {
      select('inside', 'outside');
    },
  ],
  [
    'several selected and one of them focused',
    () => {
      look({ focus: 'inside', selection: ['inside', 'outside'] });
    },
  ],
  [
    'a shape selected',
    () => {
      select('shape');
    },
  ],
  [
    'the note being moved',
    () => {
      look({ selection: ['inside'], gesture: 'move' });
    },
  ],
  [
    'another tool',
    () => {
      look({ selection: ['inside'], tool: 'text' });
    },
  ],
  [
    'the note being written',
    () => {
      isWriting = true;
    },
  ],
  [
    'no picture of the board yet',
    () => {
      engineState.value = null;
    },
  ],
])('WRK-07 AK2: with %s should not put the buttons in the way', (_case, arrange) => {
  arrange();

  expect(open().bounds.value).toBeNull();
});

it('WRK-07 AK2: with own votes should show them at the objects and at the buttons', () => {
  own.value = votes([{ object: 'inside', votes: 2 }], 1);

  const ballot = open();

  expect(ballot.badges.value).toEqual([
    { object: 'inside', corner: 'right', text: '2', isStrong: true },
  ]);
  expect(ballot.given.value).toBe(2);
  expect(ballot.counts.value).toEqual(new Map([['inside', 2]]));
});

it('WRK-07 AK3: with the vote still open and nothing given should show no numbers of others', () => {
  own.value = null;
  isResultShown = true;

  expect(open().badges.value).toEqual([]);
});

it.each([
  ['shown', true, [{ object: 'inside', corner: 'right', text: '5', isStrong: false }]],
  ['put away', false, []],
])('WRK-07 AK4: with the result %s should follow that on the board', (_case, isShown, expected) => {
  own.value = null;
  isResultShown = isShown;
  const result = { ranking: [{ object: 'inside', votes: 5 }], voters: 3 };
  vote.value = { ...openVote(0), result };

  expect(open().badges.value).toEqual(expected);
});

it.each([
  ['given', 1, 'vote.said.given 2 3'],
  ['taken back', -1, 'vote.said.taken 2 3'],
] as const)(
  'WRK-07 AK8: with a vote %s should say how many are left',
  async (_case, change, words) => {
    give.mockImplementation(() => {
      own.value = votes([], 2);
      return Promise.resolve(own.value);
    });

    await open().give(change);

    expect(give).toHaveBeenCalledExactlyOnceWith('inside', change);
    expect(announcement.value).toContain(words);
  },
);

/** What the live region says from now on, in this order. */
function listen(): string[] {
  const said: string[] = [];
  const stop = watch(
    announcement,
    (words) => {
      said.push(words.replace('\u{200B}', ''));
    },
    { flush: 'sync' },
  );
  onTestFinished(stop);
  return said;
}

it('WRK-07 AK8: with a second press refused before the first is counted should say the reason last', async () => {
  const first = Promise.withResolvers<OwnVotes>();
  give.mockReturnValueOnce(first.promise).mockResolvedValueOnce('object_full');
  const said = listen();
  const ballot = open();
  const both = [ballot.give(1), ballot.give(1)];
  await vi.advanceTimersByTimeAsync(0);
  const before = [...said];

  first.resolve(votes([{ object: 'inside', votes: 1 }], 2));
  await Promise.all(both);

  expect(before).toEqual([]);
  expect(said).toEqual(['vote.said.given 2 3', 'vote.refused.object_full']);
});

it('WRK-07 AK8: with two quick votes should say for each how many were left', async () => {
  own.value = votes([{ object: 'inside', votes: 2 }], 1);
  give.mockResolvedValueOnce(votes([], 2)).mockResolvedValueOnce(votes([], 1));
  const said = listen();
  const ballot = open();

  await Promise.all([ballot.give(1), ballot.give(1)]);

  expect(said).toEqual(['vote.said.given 2 3', 'vote.said.given 1 3']);
});

it('WRK-07 AK8: with the first of two presses lost should still say what came of the second', async () => {
  give.mockRejectedValueOnce(new ApiError('offline')).mockResolvedValueOnce(votes([], 2));
  const said = listen();
  const ballot = open();

  await Promise.all([ballot.give(1), ballot.give(1)]);

  expect(notices.value.map((notice) => notice.text)).toEqual(['the usual words']);
  expect(said).toEqual(['vote.said.given 2 3']);
});

it('WRK-07 AK2: with no vote left should tell screen readers instead of counting, and leave no notice', async () => {
  give.mockResolvedValue('none_left');

  await open().give(1, 'outside');

  expect(give).toHaveBeenCalledExactlyOnceWith('outside', 1);
  expect(announcement.value).toContain('vote.refused.none_left');
  expect(notices.value).toEqual([]);
});

it('WRK-07 AK1: with no vote left should know beforehand that none can be given', () => {
  own.value = votes([{ object: 'outside', votes: 3 }], 0);

  expect(open().refusals('inside')).toEqual({ give: 'none_left', take: 'none_given' });
});

it('WRK-07 AK2: with no connection should say why the vote did not count', async () => {
  give.mockRejectedValue(new ApiError('offline'));

  await open().give(1);

  expect(notices.value.map((notice) => notice.text)).toEqual(['the usual words']);
});

it('WRK-07 AK2: with the object gone should say nothing, because its votes are gone with it', async () => {
  give.mockRejectedValue(new ApiError('not_found'));

  await open().give(1);

  expect(notices.value).toEqual([]);
});

/** The answer to a vote arrives after the news of the end. */
function endMeanwhile(next: VoteInfo | null): void {
  give.mockImplementation(() => {
    vote.value = next;
    own.value = next?.result === null ? votes([]) : null;
    return Promise.resolve(votes([], 2));
  });
}

const closed: VoteInfo = { ...openVote(0), result: { ranking: [], voters: 1 } };

it.each([
  ['given', 1, closed, 'vote.said.givenAtEnd'],
  ['taken back', -1, closed, 'vote.said.takenAtEnd'],
  ['given', 1, { ...openVote(5 * minute), id: 'next' }, 'vote.said.givenAtEnd'],
  ['given', 1, null, 'vote.said.givenAtEnd'],
] as const)(
  'WRK-07 AK8: with the end coming while a vote is being %s should say that it has counted, and no number',
  async (_case, change, next, words) => {
    endMeanwhile(next);

    await open().give(change);

    expect(announcement.value.replace('\u200B', '')).toBe(words);
    expect(notices.value).toEqual([]);
  },
);

it.each([
  ['given', 1, 'vote.said.givenTooLate'],
  ['taken back', -1, 'vote.said.takenTooLate'],
] as const)(
  'WRK-07 AK8: with a vote %s after the end should say that this did not count, and no number',
  async (_case, change, words) => {
    give.mockRejectedValue(new ApiError('vote_over'));

    await open().give(change);

    expect(notices.value.map((notice) => notice.text)).toEqual([words]);
  },
);

it('WRK-07 AK9: with somebody who may no longer vote by then should say no number', async () => {
  const before = announcement.value;
  give.mockImplementation(() => {
    own.value = null;
    return Promise.resolve(votes([], 2));
  });

  await open().give(1);

  expect(announcement.value).toBe(before);
  expect(notices.value).toEqual([]);
});

it('WRK-07 AK9: with somebody who takes no part should send nothing, also for a note they name', async () => {
  own.value = null;

  await open().give(1, 'inside');

  expect(give).not.toHaveBeenCalled();
});

it.each([
  ['+', 1],
  ['-', -1],
] as const)('WRK-07 AK8: with "%s" on a note should change its votes', (name, change) => {
  look({ focus: 'inside', selection: ['inside', 'outside'] });

  const isMeant = open().press(key(name));

  expect(isMeant).toBe(true);
  expect(give).toHaveBeenCalledExactlyOnceWith('inside', change);
});

it.each<[string, Partial<KeyboardEvent> & { key: string }, string[]]>([
  ['Ctrl and plus, which enlarges the page', { key: '+', ctrlKey: true }, ['inside']],
  ['Cmd and minus', { key: '-', metaKey: true }, ['inside']],
  ['Alt and plus', { key: '+', altKey: true }, ['inside']],
  ['another key', { key: 'n' }, ['inside']],
  ['plus on something without votes', { key: '+' }, ['shape']],
])(
  'WRK-07 AK8: with %s should leave the key to others',
  (_case, { key: name, ...more }, selection) => {
    select(...selection);

    const isMeant = open().press(key(name, more));

    expect(isMeant).toBe(false);
    expect(give).not.toHaveBeenCalled();
  },
);

it.each([
  ['own votes', () => undefined, 'vote.described.own Bread 2'],
  [
    'the votes of all',
    () => {
      own.value = null;
      isResultShown = true;
      const result = { ranking: [{ object: 'inside', votes: 5 }], voters: 3 };
      vote.value = { ...openVote(0), result };
    },
    'vote.described.all Bread 5',
  ],
  [
    'no votes',
    () => {
      own.value = votes([]);
    },
    'Bread',
  ],
])('WRK-07 AK2: with %s should say them with the object', (_case, arrange, expected) => {
  own.value = votes([{ object: 'inside', votes: 2 }]);
  arrange();

  expect(open().describe('Bread', 'inside')).toBe(expected);
});
