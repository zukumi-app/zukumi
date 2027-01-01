import type { PresentPerson } from '@zukumi/model';
import type { BoardView, PersonRef, WorkshopState } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, shallowRef, type EffectScope } from 'vue';
import { runningRound, workshopState } from '../workshop/test-support';
import { useGathering, type BoardHandle } from './gathering';

const noon = Date.parse('2026-12-23T12:00:00.000Z');
const mira = { id: 'mira', name: 'Mira', color: 'berry', label: null } as const;
const viewAt = (x: number): BoardView => ({ center: { x, y: 0 }, zoom: 1 });
const place = { x: 0, y: 0, width: 100, height: 100 };
const still = { pointer: null, selection: [], writing: null, moving: null };
const people = shallowRef<readonly PresentPerson[]>([]);
const board = {
  view: vi.fn<BoardHandle['view']>(),
  show: vi.fn<BoardHandle['show']>(),
  showArea: vi.fn<BoardHandle['showArea']>(),
  areaOf: vi.fn<BoardHandle['areaOf']>(),
  isBusy: vi.fn<BoardHandle['isBusy']>(),
  isActing: vi.fn<BoardHandle['isActing']>(),
  summon: vi.fn<BoardHandle['summon']>(),
  frames: vi.fn<BoardHandle['frames']>(),
  nameOf: vi.fn<BoardHandle['nameOf']>(),
  showObject: vi.fn<BoardHandle['showObject']>(),
};
const called = vi.fn<() => void>();
const moved = vi.fn<(by: PersonRef, back: () => void) => void>();
let scope: EffectScope;

/** Mira in one tab. */
function tab(connection: string, view?: BoardView): PresentPerson {
  const presence = view === undefined ? still : { ...still, view };
  return {
    connection,
    account: mira.id,
    name: mira.name,
    color: mira.color,
    label: null,
    presence,
  };
}

function open(own = 'jonas', isLinked = false): ReturnType<typeof useGathering> {
  const gathering = scope.run(() =>
    useGathering({ people, isLinked, own: () => own, board: () => board, called, moved }),
  );
  if (gathering === undefined) throw new Error('The scope has ended');
  return gathering;
}

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
  vi.resetAllMocks();
  board.isBusy.mockReturnValue(false);
  people.value = [tab('c1', viewAt(10))];
  scope = effectScope();
  return () => {
    scope.stop();
    vi.useRealTimers();
  };
});

it('ZUS-03 AK1: with a person open in two tabs should follow the one that shows something', () => {
  people.value = [tab('c1'), tab('c2', viewAt(20))];

  open().follow(mira);

  expect(board.show).toHaveBeenCalledExactlyOnceWith(viewAt(20));
});

it('ZUS-03 AK3: with a moderator at work should start where they are', () => {
  open().arrive(workshopState({ moderator: { person: mira, isAway: false } }));

  expect(board.show).toHaveBeenCalledExactlyOnceWith(viewAt(10));
});

it('ZFL-02 AK4: with a round going on should start where everybody writes', () => {
  const rect = { x: 0, y: 0, width: 100, height: 100 };
  const round = { ...runningRound(60_000), area: { type: 'view', rect } } as const;

  open().arrive(workshopState({ round, moderator: { person: mira, isAway: false } }));

  expect(board.showArea).toHaveBeenCalledExactlyOnceWith(rect);
  expect(board.show).not.toHaveBeenCalled();
});

/** The first of two steps is running, with a frame. */
const stepIn = (frame: string | null): WorkshopState['agenda'] => ({
  current: 'step',
  steps: [
    { id: 'step', brief: '', frame, durationMs: null, tools: null, activity: { type: 'open' } },
  ],
});

it.each([
  ['a round', { round: { ...runningRound(60_000), area: { type: 'view', rect: place } } }],
  ['a step', { agenda: stepIn('frame') }],
  ['the moderator', {}],
] as const)('ZFL-02 AK4: with a link to an object should stay there despite %s', (_case, state) => {
  board.areaOf.mockReturnValue(place);

  open('jonas', true).arrive(
    workshopState({ ...state, moderator: { person: mira, isAway: false } }),
  );

  expect(board.showArea).not.toHaveBeenCalled();
  expect(board.show).not.toHaveBeenCalled();
});

it('ZFL-02 AK4: with a step going on in a frame should start there, before the moderator', () => {
  board.areaOf.mockReturnValue(place);

  open().arrive(
    workshopState({ agenda: stepIn('frame'), moderator: { person: mira, isAway: false } }),
  );

  expect(board.areaOf).toHaveBeenCalledWith('frame');
  expect(board.showArea).toHaveBeenCalledExactlyOnceWith(place);
  expect(board.show).not.toHaveBeenCalled();
});

it.each([
  ['without a frame', null],
  ['whose frame is gone', 'gone'],
])('ZFL-02 AK4: with a step %s should start where the moderator is', (_case, frame) => {
  board.areaOf.mockReturnValue(null);

  open().arrive(
    workshopState({ agenda: stepIn(frame), moderator: { person: mira, isAway: false } }),
  );

  expect(board.show).toHaveBeenCalledExactlyOnceWith(viewAt(10));
});

it('ZUS-03 AK3: with a round on the whole board should start where the moderator is', () => {
  const round = { ...runningRound(60_000), area: { type: 'board' } } as const;

  open().arrive(workshopState({ round, moderator: { person: mira, isAway: false } }));

  expect(board.showArea).not.toHaveBeenCalled();
  expect(board.show).toHaveBeenCalledExactlyOnceWith(viewAt(10));
});

it('ZUS-03 AK3: with every further state should leave the view alone', () => {
  const { arrive } = open();
  arrive(workshopState());

  arrive(workshopState({ moderator: { person: mira, isAway: false } }));

  expect(board.show).not.toHaveBeenCalled();
});

it('WRK-11 AK1: with a presentation going on should leave the view to the slide', () => {
  const presentation = { id: 'talk', presenter: mira, frame: 'frame' };

  open().arrive(workshopState({ presentation, moderator: { person: mira, isAway: false } }));

  expect(board.show).not.toHaveBeenCalled();
});

it('ZUS-03 AK3: with the moderator known only after the workshop should still start where they are', () => {
  people.value = [];
  open().arrive(workshopState({ moderator: { person: mira, isAway: false } }));
  people.value = [tab('c1')];

  people.value = [tab('c1', viewAt(10))];

  expect(board.show).toHaveBeenCalledExactlyOnceWith(viewAt(10));
});

it.each([
  [
    'an own input meanwhile',
    (gathering: ReturnType<typeof open>) => {
      gathering.stop();
    },
  ],
  [
    'more than two seconds passed',
    () => {
      vi.advanceTimersByTime(2_001);
    },
  ],
])('ZUS-03 AK3, ZFL-01 AK4: with %s should leave the view alone', (_case, happen) => {
  people.value = [];
  const gathering = open();
  gathering.arrive(workshopState({ moderator: { person: mira, isAway: false } }));
  const wasLed = gathering.isLed.value;
  happen(gathering);

  people.value = [tab('c1', viewAt(10))];

  expect(wasLed).toBe(true);
  expect(gathering.isLed.value).toBe(false);
  expect(board.show).not.toHaveBeenCalled();
});

it('ZUS-03 AK3: with somebody else moderating meanwhile should not go to the former moderator', () => {
  people.value = [];
  const { arrive } = open();
  arrive(workshopState({ moderator: { person: mira, isAway: false } }));
  arrive(workshopState({ moderator: { person: { ...mira, id: 'aylin' }, isAway: false } }));

  people.value = [tab('c1', viewAt(10))];

  expect(board.show).not.toHaveBeenCalled();
});

it('ZUS-03 AK3: with an own input before the workshop is known should leave the view alone', () => {
  const { isLed, stop, arrive } = open();
  const wasLed = isLed.value;
  stop();

  arrive(workshopState({ moderator: { person: mira, isAway: false } }));

  expect([wasLed, isLed.value]).toEqual([true, false]);
  expect(board.show).not.toHaveBeenCalled();
});

it('ZUS-03 AK3: with the moderator away should leave the view alone', () => {
  open().arrive(workshopState({ moderator: { person: mira, isAway: true } }));

  expect(board.show).not.toHaveBeenCalled();
});

it('ZUS-03 AK2: with an own call to the group should not move the caller', () => {
  open('mira').summoned({ by: mira, view: viewAt(30) });

  expect(board.show).not.toHaveBeenCalled();
});

it('ZUS-03 AK2: with a call to the group should no longer follow somebody else', () => {
  const { follow, followed, summoned } = open();
  follow(mira);

  summoned({ by: mira, view: viewAt(30) });

  expect(followed.value).toBeNull();
  expect(board.show).toHaveBeenLastCalledWith(viewAt(30));
});

it('ZUS-03 AK2: with everybody called should send the own view', () => {
  board.view.mockReturnValue(viewAt(5));

  open('mira').summon();

  expect(board.summon).toHaveBeenCalledExactlyOnceWith(viewAt(5));
});
