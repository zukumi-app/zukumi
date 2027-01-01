import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import * as routes from './routes';
import { agendaStep, minute, noon, runningTimer, workshopState } from './test-support';
import { useWorkshop, type Workshop } from './use-workshop';

/** Of what the person sees. */
const middle = { x: 600, y: 400 };

vi.mock('./routes');
const server = vi.mocked(routes);

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: noon });
  return () => {
    vi.useRealTimers();
  };
});

it('WRK-03 AK1: with a timer started should show the answer of the server', async () => {
  const answer = workshopState({ timer: runningTimer(5 * minute) });
  server.startTimer.mockResolvedValue(answer);
  const workshop = useWorkshop('board', () => middle);

  await workshop.startTimer(5 * minute);

  expect(workshop.state.value).toEqual(answer);
});

it('WRK-03 AK2: with an answer from the server should follow its clock', async () => {
  const serverTime = new Date(noon - minute).toISOString();
  server.loadWorkshop.mockResolvedValue(workshopState({ serverTime }));
  const workshop = useWorkshop('board', () => middle);

  await workshop.load();

  expect(workshop.clock.at(noon)).toBe(noon - minute);
});

it('WRK-03 AK2: with the device clock changed and a slow new connection should be off by less than a second', () => {
  const workshop = useWorkshop('board', () => middle);
  workshop.connected(new Date(noon).toISOString());
  const [hour, delay] = [60 * minute, 800];
  vi.setSystemTime(noon + hour);

  workshop.connected(new Date(noon + minute).toISOString());
  vi.setSystemTime(noon + hour + delay);

  const now = noon + minute + delay;
  expect(Math.abs(workshop.clock.at(Date.now()) - now)).toBeLessThan(1_000);
});

it('with an older state arriving late should keep the newer one', () => {
  const workshop = useWorkshop('board', () => middle);
  workshop.receive(workshopState({ version: 3, brief: 'New' }));

  workshop.receive(workshopState({ version: 2, brief: 'Old' }));

  expect(workshop.state.value?.brief).toBe('New');
});

it('with the same version should notice that the moderator is away', () => {
  const person = { id: 'mira', name: 'Mira', color: 'berry', label: null } as const;
  const workshop = useWorkshop('board', () => middle);
  workshop.receive(workshopState({ moderator: { person, isAway: false } }));

  workshop.receive(workshopState({ moderator: { person, isAway: true } }));

  expect(workshop.state.value?.moderator?.isAway).toBe(true);
});

it('with a server that offers no workshop should stay without one', async () => {
  server.loadWorkshop.mockRejectedValue(new ApiError('not_found'));
  const workshop = useWorkshop('board', () => middle);

  await workshop.load();

  expect(workshop.state.value).toBeNull();
});

it('with a timer that somebody else has removed should show the state of now', async () => {
  server.changeTime.mockRejectedValue(new ApiError('nothing_running'));
  server.loadWorkshop.mockResolvedValue(workshopState({ version: 7 }));
  const workshop = useWorkshop('board', () => middle);

  await workshop.changeTime('pause').catch(() => undefined);

  expect(workshop.state.value?.version).toBe(7);
});

it('with a refused change should pass the error on', async () => {
  server.finishWorkshop.mockRejectedValue(new ApiError('unavailable'));

  await expect(useWorkshop('board', () => middle).finish()).rejects.toMatchObject({
    code: 'unavailable',
  });
});

it('WRK-04 AK12: with the next step should send the middle of the view with it', async () => {
  server.startNextStep.mockResolvedValue(workshopState());
  const workshop = useWorkshop('board', () => middle);

  await workshop.startNextStep({ from: 'first' });

  expect(server.startNextStep).toHaveBeenCalledExactlyOnceWith('board', { from: 'first' }, middle);
});

const step = agendaStep('first', { type: 'open' });

type Changing =
  | 'changeWorkshop'
  | 'removeTimer'
  | 'changeTime'
  | 'saveAgenda'
  | 'chooseModerator'
  | 'finishWorkshop';

it.each<[string, Changing, (workshop: Workshop) => Promise<void>, unknown[]]>([
  ['a brief', 'changeWorkshop', (workshop) => workshop.change({ brief: 'Go' }), [{ brief: 'Go' }]],
  ['the timer taken away', 'removeTimer', (workshop) => workshop.removeTimer(), []],
  ['a pause', 'changeTime', (workshop) => workshop.changeTime('pause'), ['pause']],
  ['an agenda', 'saveAgenda', (workshop) => workshop.saveAgenda([step], 4), [[step], 4]],
  [
    'the moderation handed on',
    'chooseModerator',
    (workshop) => workshop.chooseModerator('jonas'),
    ['jonas'],
  ],
  ['the end of the workshop', 'finishWorkshop', (workshop) => workshop.finish(), []],
])(
  'WRK-01, WRK-02, WRK-03: with %s should send it and show what the server makes of it',
  async (_case, route, act, sent) => {
    const answer = workshopState({ version: 9 });
    server[route].mockResolvedValue(answer);
    const workshop = useWorkshop('board', () => middle);

    await act(workshop);

    expect(server[route]).toHaveBeenCalledExactlyOnceWith('board', ...sent);
    expect(workshop.state.value).toEqual(answer);
  },
);

it('WRK-01 AK3: with the moderation wanted should ask for it and leave the state as it is', async () => {
  server.requestModeration.mockResolvedValue();
  const workshop = useWorkshop('board', () => middle);
  workshop.receive(workshopState({ version: 3 }));

  await workshop.requestModeration();

  expect(server.requestModeration).toHaveBeenCalledExactlyOnceWith('board');
  expect(workshop.state.value?.version).toBe(3);
});

it('with a workshop that cannot be loaded should pass the error on', async () => {
  server.loadWorkshop.mockRejectedValue(new ApiError('offline'));

  await expect(useWorkshop('board', () => middle).load()).rejects.toMatchObject({
    code: 'offline',
  });
});

it('WRK-02 AK3: with an agenda refused because of a newer state should show that state', async () => {
  server.saveAgenda.mockRejectedValue(new ApiError('version_mismatch'));
  server.loadWorkshop.mockResolvedValue(workshopState({ version: 8 }));
  const workshop = useWorkshop('board', () => middle);

  await workshop.saveAgenda([step], 4).catch(() => undefined);

  expect(workshop.state.value?.version).toBe(8);
});
