import type { PresentPerson, Right } from '@zukumi/model';
import {
  readingMs,
  type Incognito,
  type Me,
  type PersonRef,
  type WorkshopState,
} from '@zukumi/model/service';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, onBeforeUnmount, shallowRef, watch, type Ref, type ShallowRef } from 'vue';
import { announcement } from '../announce/announcer';
import * as accountRoutes from '../api/routes';
import { mountSetup } from '../board/test-support';
import type { SessionState } from '../connection/session-contract';
import type { BoardHandle } from '../follow/gathering';
import { dismissNotices, notices } from '../notice/notices';
import type { RoundProgress } from '../rounds/use-board-round';
import { forgetSession, startSession } from '../session/session';
import * as voteRoutes from '../votes/routes';
import { useBoardWorkshop } from './board-workshop';
import * as routes from './routes';
import { minute, noon, openVote, runningRound, workshopState } from './test-support';
import { meOf, preferencesOf } from '../session/test-support';

vi.mock('../api/routes');
vi.mock('../votes/routes');
vi.mock('./routes');

const board = 'board';
const mira: PersonRef = { id: 'mira', name: 'Mira', color: 'ocean', label: null };
const jonas: PersonRef = { id: 'jonas', name: 'Jonas', color: 'copper', label: null };
const targets = {
  setLanguage: () => Promise.resolve(),
  setColorScheme: () => undefined,
  notKept: () => undefined,
};

let page: EventTarget;
let right: ShallowRef<Right>;
let isVisit: Ref<boolean>;
let session: Ref<Pick<SessionState, 'people'> | null>;
let handle: Ref<BoardHandle | null>;
let opened: ReturnType<typeof mountSetup<ReturnType<typeof useBoardWorkshop>>>;

beforeEach(async () => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: noon });
  page = new EventTarget();
  const kept = new Map<string, string>();
  for (const [name, use] of Object.entries({
    addEventListener: page.addEventListener.bind(page),
    removeEventListener: page.removeEventListener.bind(page),
    computed,
    onBeforeUnmount,
    shallowRef,
    watch,
    useText:
      () =>
      (key: string, values: Record<string, string> = {}) =>
        [key, ...Object.values(values)].join(' '),
    useProblemText: () => () => 'problem',
    useRoute: () => ({ hash: '' }),
    localStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    },
  })) {
    vi.stubGlobal(name, use);
  }
  vi.mocked(voteRoutes.loadOwnVotes).mockResolvedValue({
    ...{ vote: 'vote', choices: [], left: 3, isDone: false },
  });
  forgetSession();
  await signIn({ role: 'member' });
  right = shallowRef<Right>('edit');
  isVisit = shallowRef(false);
  session = shallowRef<Pick<SessionState, 'people'> | null>(null);
  handle = shallowRef<BoardHandle | null>(null);
  opened = mountSetup(() => useBoardWorkshop(board, { session, right, isVisit, handle }));
  return () => {
    opened.unmount();
    dismissNotices();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

/** A board on which nothing happens. */
function handleOf(change: Partial<BoardHandle>): BoardHandle {
  return {
    ...{ view: () => null, show: () => undefined, showArea: () => undefined },
    ...{ areaOf: () => null, nameOf: () => null, frames: () => [] },
    ...{ isActing: () => false, isBusy: () => false, summon: () => undefined },
    showObject: () => undefined,
    ...change,
  };
}

function presentPerson(person: PersonRef): PresentPerson {
  const presence = { pointer: null, selection: [], writing: null, moving: null };
  const { id, color } = person;
  return { name: person.name ?? '', color, label: null, connection: id, account: id, presence };
}

async function signIn(more: Partial<Me>): Promise<void> {
  const preferences = preferencesOf({ language: 'en', colorScheme: 'system' });
  const me = meOf({ person: mira, role: 'member', board: null, preferences, ...more });
  vi.mocked(accountRoutes.loadMe).mockResolvedValue(me);
  await startSession(targets);
}

/** The server tells everybody about the new state. */
async function tell(changes: Partial<WorkshopState>): Promise<void> {
  opened.result.receive({ type: 'workshop', state: workshopState(changes) });
  await vi.advanceTimersByTimeAsync(0);
}

it('WRK-01 AK1: with nobody in charge should let an editor moderate', async () => {
  await tell({});

  expect(opened.result.powers.value).toEqual({ mayModerate: true, mayControl: true });
});

it('WRK-01 AK1: with somebody else in charge should not let others control the workshop', async () => {
  await tell({ moderator: { person: jonas, isAway: false } });

  expect(opened.result.powers.value.mayControl).toBe(false);
});

it('ZUG-10: with the right to edit taken away should take the powers at once', async () => {
  await tell({});

  right.value = 'view';

  expect(opened.result.powers.value).toEqual({ mayModerate: false, mayControl: false });
});

it('with a wish to moderate should offer to hand it on with one click', async () => {
  vi.mocked(routes.chooseModerator).mockResolvedValue(
    workshopState({ moderator: { person: jonas, isAway: false } }),
  );
  await tell({ moderator: { person: mira, isAway: false } });

  opened.result.receive({ type: 'moderation_requested', by: jonas });

  expect(notices.value.at(-1)?.text).toBe('workshop.moderator.wish Jonas');
  notices.value.at(-1)?.action?.run();
  expect(routes.chooseModerator).toHaveBeenCalledWith(board, 'jonas');
});

it('WRK-05: with a vote begun should say its question once', async () => {
  await tell({ version: 1, vote: openVote(5 * minute) });

  expect(announcement.value).toContain('vote.said.started What comes first?');
});

it('WRK-05: with a vote just closed should show its result until the person has seen enough', async () => {
  const closed: WorkshopState['vote'] = {
    ...openVote(0),
    endsAt: new Date(noon - minute).toISOString(),
    result: { voters: 2, ranking: [] },
  };
  await tell({ vote: closed });
  expect(opened.result.shownVote.value?.id).toBe('vote');

  opened.result.hideResult();

  expect(opened.result.shownVote.value).toBeNull();
});

it('WRK-07: with a result of half an hour ago should no longer show it by itself', async () => {
  await tell({
    vote: {
      ...openVote(0),
      endsAt: new Date(noon - 30 * minute).toISOString(),
      result: { voters: 2, ranking: [] },
    },
  });

  expect(opened.result.shownVote.value).toBeNull();
});

it('with the own votes changed in another tab and no answer should say what went wrong', async () => {
  await tell({ vote: openVote(5 * minute) });
  vi.mocked(voteRoutes.loadOwnVotes).mockRejectedValue(new Error('offline'));

  opened.result.receive({ type: 'own_votes_changed' });
  await vi.advanceTimersByTimeAsync(0);

  expect(notices.value.at(-1)?.text).toBe('problem');
});

it('ZUG-10 AK5: with a visit for the administration should neither lead nor load any votes', async () => {
  isVisit.value = true;

  await tell({ vote: openVote(5 * minute) });

  expect(opened.result.powers.value).toEqual({ mayModerate: false, mayControl: false });
  expect(voteRoutes.loadOwnVotes).not.toHaveBeenCalled();
});

it.each(['pointerdown', 'wheel', 'keydown'])(
  'ZUS-03 AK1: with an own "%s" should stop following somebody',
  async (input) => {
    session.value = { people: [presentPerson(jonas)] };
    opened.result.gathering.follow(jonas);
    await vi.advanceTimersByTimeAsync(0);
    const before = opened.result.gathering.followed.value?.name;

    page.dispatchEvent(new Event(input));

    expect(before).toBe('Jonas');
    expect(opened.result.gathering.followed.value).toBeNull();
  },
);

it('WRK-05: with a vote ended while the person looks on should say so', async () => {
  await tell({ version: 1, vote: openVote(5 * minute) });

  await tell({ version: 2, vote: { ...openVote(0), result: { ranking: [], voters: 0 } } });

  expect(announcement.value).toContain('vote.ended');
});

it('WRK-07 AK3: with news about how many are done should show it', async () => {
  await tell({ vote: openVote(5 * minute) });

  opened.result.receive({ type: 'vote_progress', vote: 'vote', done: 1, total: 4 });

  expect(opened.result.voting.progress.value).toEqual({ done: 1, total: 4 });
});

it('with own votes that cannot be loaded should say what went wrong', async () => {
  vi.mocked(voteRoutes.loadOwnVotes).mockRejectedValue(new Error('offline'));

  await tell({ vote: openVote(5 * minute) });

  expect(notices.value.at(-1)?.text).toBe('problem');
});

it.each([
  ['open to guests', true, 1],
  ['only for people with an account', false, 0],
])(
  'WRK-07 AK9: with a guest without an account and a vote %s should ask for own votes only then',
  async (_case, guestsMayVote, times) => {
    await signIn({ role: 'link_guest' });

    await tell({ vote: { ...openVote(5 * minute), guestsMayVote } });

    expect(voteRoutes.loadOwnVotes).toHaveBeenCalledTimes(times);
  },
);

it('WRK-07: with no vote there should have no result to put away', async () => {
  await tell({});

  opened.result.hideResult();

  await tell({ version: 2, vote: openVote(5 * minute) });
  expect(opened.result.shownVote.value?.id).toBe('vote');
});

it('WRK-05 AK1: with news about the round should show how many are done and that one is done oneself', async () => {
  await tell({ round: runningRound(5 * minute) });
  const progress: RoundProgress = {
    ...{ type: 'round_progress', round: 'round', notes: [] },
    ...{ done: 2, total: 3 },
  };

  opened.result.receive(progress);
  opened.result.receive({ type: 'own_hidden_notes', round: 'round', notes: [], isDone: true });

  expect(opened.result.round.progress.value).toEqual(progress);
  expect(opened.result.round.isDone.value).toBe(true);
});

it('WRK-03 AK2: with a new connection should follow the clock of the server', () => {
  const serverTime = new Date(noon + minute).toISOString();

  opened.result.receive({ type: 'connected', serverTime });

  expect(opened.result.workshop.clock.at(noon)).toBe(noon + minute);
});

it('WRK-07 AK2: with the connection back during a vote should load the own votes again', async () => {
  await tell({ vote: openVote(5 * minute) });
  vi.mocked(voteRoutes.loadOwnVotes).mockClear();

  opened.result.receive({ type: 'connected', serverTime: new Date(noon).toISOString() });
  await vi.advanceTimersByTimeAsync(0);

  expect(voteRoutes.loadOwnVotes).toHaveBeenCalledExactlyOnceWith(board, 'vote');
});

it.each(['reactions_changed', 'reports_changed', 'withheld_changed'] as const)(
  'with the news "%s", which others take care of, should leave the workshop as it is',
  async (type) => {
    await tell({ version: 4, brief: 'Go' });

    opened.result.receive({ type });

    expect(opened.result.workshop.state.value).toMatchObject({ version: 4, brief: 'Go' });
    expect(notices.value).toEqual([]);
    expect(routes.loadWorkshop).not.toHaveBeenCalled();
  },
);

describe('with the board on the screen', () => {
  const here = { center: { x: 1, y: 2 }, zoom: 1 };
  const there = { center: { x: 900, y: 0 }, zoom: 2 };
  const show = vi.fn<BoardHandle['show']>();

  beforeEach(() => {
    show.mockReset();
    handle.value = handleOf({ view: () => here, show });
  });

  it('ZUS-03 AK2: with everybody called by somebody else should go there and offer the way back', () => {
    opened.result.receive({ type: 'summoned', by: jonas, view: there });

    const [notice] = notices.value;
    expect(notice?.text).toBe('follow.summoned Jonas');
    expect(show).toHaveBeenLastCalledWith(there);
    notice?.action?.run();
    expect(show).toHaveBeenLastCalledWith(here);
  });

  it('ZUS-03 AK2: with everybody called by the person should only say that it has worked', () => {
    opened.result.receive({ type: 'summoned', by: mira, view: there });

    expect(notices.value.map(({ text }) => text)).toEqual(['follow.called']);
    expect(show).not.toHaveBeenCalled();
  });

  it('WRK-04 AK12: with the next step should send where the person is looking', async () => {
    vi.mocked(routes.startNextStep).mockResolvedValue(workshopState());

    await opened.result.workshop.startNextStep({ from: null });

    expect(routes.startNextStep).toHaveBeenCalledExactlyOnceWith(
      board,
      { from: null },
      here.center,
    );
  });
});

describe('with a round that hides who works where', () => {
  const incognito: Incognito = {
    ...{ round: 'round', center: { x: 1, y: 2 } },
    ...{ startsAt: new Date(noon).toISOString(), endsAt: null },
  };

  it('WRK-04 AK14: with its start should say once that pointers and names are hidden', async () => {
    await tell({ version: 1, incognito });

    await tell({ version: 2, incognito: { ...incognito, round: 'next' } });

    expect(notices.value.map((notice) => notice.text)).toEqual(['rounds.placesHidden']);
  });

  it('WRK-04 AK14, WRK-06 AK5: with everybody having had time to read should say that it is over, in a notice that goes by itself', async () => {
    const endsAt = new Date(noon + readingMs).toISOString();
    await tell({ incognito: { ...incognito, endsAt } });
    dismissNotices();

    await vi.advanceTimersByTimeAsync(readingMs);

    expect(notices.value).toMatchObject([{ text: 'rounds.ended' }]);
    await vi.advanceTimersByTimeAsync(minute);
    expect(notices.value).toEqual([]);
  });

  it('WRK-04 AK14: with the board opened after its end should say nothing', async () => {
    await tell({ incognito: null });

    expect(notices.value).toEqual([]);
  });

  it('WRK-04 AK14: with its start should stop following somebody', async () => {
    const people = [presentPerson(jonas)];
    session.value = { people };
    opened.result.gathering.follow(jonas);
    const before = opened.result.gathering.followed.value?.name;

    await tell({ incognito });

    expect(before).toBe('Jonas');
    expect(opened.result.gathering.followed.value).toBeNull();
  });
});
