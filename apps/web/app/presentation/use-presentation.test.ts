import type { BoardView, PersonRef, WorkshopPatch, WorkshopState } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, shallowRef, type EffectScope } from 'vue';
import { noon, workshopState } from '../workshop/test-support';
import type { Slide } from './slides';
import { usePresentation, type Presentation } from './use-presentation';

const mira = { id: 'mira', name: 'Mira', color: 'berry', label: null } as const;
const jonas = { id: 'jonas', name: 'Jonas', color: 'berry', label: null } as const;
const elsewhere: BoardView = { center: { x: 700, y: 300 }, zoom: 0.8 };
const slides = shallowRef<readonly Slide[]>([]);
const state = shallowRef<WorkshopState | null>(null);
const mayControl = shallowRef(true);
const board = {
  view: vi.fn<() => BoardView | null>(),
  show: vi.fn<(view: BoardView) => void>(),
  isBusy: vi.fn<() => boolean>(),
};
const change = vi.fn<(patch: WorkshopPatch) => Promise<void>>();
const failed = vi.fn<(error: unknown) => void>();
const ended = vi.fn<() => void>();
const afterFullScreen = vi.fn<(run: () => void) => void>();
const handedOver = vi.fn<(presenter: PersonRef) => void>();
let scope: EffectScope;

const at = (frame: string | null, presenter: PersonRef = mira, id = 'talk'): WorkshopState =>
  workshopState({ presentation: frame === null ? null : { id, presenter, frame } });

function open(own: string): Presentation {
  const presentation = scope.run(() =>
    usePresentation({
      state,
      slides,
      mayControl,
      own: () => own,
      board: () => board,
      isInvitationSeen: () => true,
      change,
      failed,
      joined: () => undefined,
      ended,
      afterFullScreen,
      handedOver,
    }),
  );
  if (presentation === undefined) throw new Error('The scope has ended');
  return presentation;
}

/** Somebody already on the board when the presentation begins. */
function audience(): Presentation {
  state.value = at(null);
  const presentation = open('aylin');
  state.value = at('a');
  return presentation;
}

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
  vi.resetAllMocks();
  board.view.mockReturnValue(elsewhere);
  board.isBusy.mockReturnValue(false);
  change.mockResolvedValue();
  afterFullScreen.mockImplementation((run) => {
    run();
  });
  slides.value = ['a', 'b', 'c'].map((id) => ({ id, name: id }));
  state.value = null;
  mayControl.value = true;
  scope = effectScope();
  return () => {
    scope.stop();
    vi.useRealTimers();
  };
});

it('WRK-11 AK1: with a presentation beginning should warn before the view moves', () => {
  const { slide, call } = audience();

  expect(call.value).toMatchObject({ type: 'announced', seconds: 5 });
  expect(slide.value).toBeNull();
});

it('WRK-11 AK1: with nothing chosen should show the slide after the warning', () => {
  const { slide } = audience();

  vi.advanceTimersByTime(5_000);

  expect(slide.value).toBe('a');
});

it('WRK-11 AK1: with "stay here" chosen should not move', () => {
  const { slide, leave } = audience();

  leave();
  vi.advanceTimersByTime(10_000);

  expect(slide.value).toBeNull();
});

it('WRK-11 AK1: with somebody back after leaving should show where the others are now', () => {
  const { slide, join, leave } = audience();
  join();
  leave();
  state.value = at('c');

  join();

  expect(slide.value).toBe('c');
});

it('WRK-11 AK1: with somebody writing when the slides begin should wait for them', () => {
  board.isBusy.mockReturnValue(true);
  const { slide, call } = audience();

  vi.advanceTimersByTime(5_000);

  expect(slide.value).toBeNull();
  expect(call.value?.type).toBe('missed');
});

it('WRK-11 AK1: with the board opened during a presentation should begin with the slide', () => {
  const { slide } = open('aylin');

  state.value = at('b');

  expect(slide.value).toBe('b');
});

it('WRK-11 AK1: with the view moved should let the audience go', () => {
  const { slide, join, strayed } = audience();
  join();

  strayed();

  expect(slide.value).toBeNull();
});

it('WRK-11 AK3: with the view moved by the presenter should go on', () => {
  state.value = at(null);
  const { slide, strayed } = open('mira');
  state.value = at('a');

  strayed();

  expect(slide.value).toBe('a');
});

it('WRK-11 AK4: with the end should bring the view from before back', () => {
  const { join, slide } = audience();
  join();

  state.value = at(null);

  expect(slide.value).toBeNull();
  expect(board.show).toHaveBeenCalledExactlyOnceWith(elsewhere);
  expect(ended).toHaveBeenCalledOnce();
});

it('WRK-11 AK4: with the end on the full screen should bring the view back only after leaving it', () => {
  let leaveFullScreen = (): void => undefined;
  afterFullScreen.mockImplementation((run) => {
    leaveFullScreen = run;
  });
  audience().join();

  state.value = at(null);
  const early = board.show.mock.calls.length;
  leaveFullScreen();

  expect(early).toBe(0);
  expect(board.show).toHaveBeenCalledExactlyOnceWith(elsewhere);
});

it('WRK-11 AK4: with the end for somebody who has left should leave the view alone', () => {
  const { join, leave } = audience();
  join();
  leave();

  state.value = at(null);

  expect(board.show).not.toHaveBeenCalled();
});

it('WRK-11 AK4: with somebody writing at the end should not move them', () => {
  const { join } = audience();
  join();
  board.isBusy.mockReturnValue(true);

  state.value = at(null);

  expect(board.show).not.toHaveBeenCalled();
});

it('WRK-11 AK1: with the start should present the first frame of the list', async () => {
  state.value = at(null);

  await open('mira').start();

  expect(change).toHaveBeenCalledExactlyOnceWith({ presentation: { frame: 'a' } });
});

it('WRK-11 AK5: with the presentation taken over should say so and go on with the same slide', async () => {
  const { start } = audience();
  state.value = at('b');

  await start();

  expect(change).toHaveBeenCalledExactlyOnceWith({
    presentation: { frame: 'b', takesOver: true },
  });
});

it.each([
  ['somebody who looks on', 'aylin', true, 1],
  ['the new presenter', 'jonas', true, 0],
  ['somebody who has left', 'aylin', false, 0],
])(
  'WRK-11 AK5: with another presenter should tell %s as needed',
  (_case, own, isWatching, times) => {
    state.value = at('a');
    const { leave } = open(own);
    if (!isWatching) leave();

    state.value = at('a', jonas);

    expect(handedOver).toHaveBeenCalledTimes(times);
  },
);

it('WRK-11 AK5: with somebody else taking over should no longer turn pages', async () => {
  state.value = at('a');
  const { turn, isPresenting } = open('mira');
  state.value = at('a', jonas);

  await turn(1);

  expect(isPresenting.value).toBe(false);
  expect(change).not.toHaveBeenCalled();
});

it('WRK-11 AK5: with a page turned should show it before the server answers', () => {
  state.value = at('a');
  change.mockReturnValue(Promise.withResolvers<never>().promise);
  const { slide, turn } = open('mira');

  void turn(1);

  expect(slide.value).toBe('b');
});

it('WRK-11 AK5: with pages turned quickly should only send the last one after the first', async () => {
  state.value = at('a');
  let answer = (): void => undefined;
  change.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  const { turn } = open('mira');
  const turned = turn(1);
  void turn(1);
  void turn(-1);
  void turn(1);

  answer();
  await turned;

  expect(change.mock.calls).toEqual([
    [{ presentation: { frame: 'b' } }],
    [{ presentation: { frame: 'c' } }],
  ]);
});

it('WRK-11 AK5: with somebody else taking over during a request should follow them at once', () => {
  state.value = at('a');
  change.mockReturnValue(Promise.withResolvers<never>().promise);
  const { slide, turn } = open('mira');
  void turn(1);

  state.value = at('c', jonas);

  expect(slide.value).toBe('c');
});

it('WRK-11 AK5: with somebody put in charge who has not looked so far should show them the slide', () => {
  const { slide, leave, isPresenting } = audience();
  leave();

  state.value = at('b', { ...mira, id: 'aylin' });

  expect([slide.value, isPresenting.value]).toEqual(['b', true]);
});

it('WRK-11 AK5: with the slide deleted should begin with the first one after taking over', async () => {
  const { start } = audience();
  state.value = at('gone');
  change.mockImplementationOnce(() => {
    state.value = at('gone', { ...mira, id: 'aylin' });
    return Promise.resolve();
  });

  await start();

  expect(change).toHaveBeenLastCalledWith({ presentation: { frame: 'a' } });
});

it('WRK-11 AK1: with another presentation after a lost connection should invite again', () => {
  const { slide, join, call } = audience();
  join();

  state.value = at('b', mira, 'another');

  expect(board.show).toHaveBeenCalledExactlyOnceWith(elsewhere);
  expect(slide.value).toBeNull();
  expect(call.value).toMatchObject({ type: 'announced', seconds: 5 });
});

it('WRK-11 AK1: with somebody else taking over during the invitation should leave five seconds again', () => {
  const { slide, call } = audience();
  vi.advanceTimersByTime(4_000);

  state.value = at('a', jonas);
  vi.advanceTimersByTime(4_000);

  expect(call.value).toMatchObject({ by: jonas, seconds: 1 });
  expect(slide.value).toBeNull();
});

it('WRK-11 AK5: with all slides deleted should still be able to take over', async () => {
  const { start } = audience();
  slides.value = [];

  await start();

  expect(change).toHaveBeenCalledExactlyOnceWith({
    presentation: { frame: 'a', takesOver: true },
  });
});

it('WRK-11 AK5: with a page refused should go back to the slide of all others', async () => {
  state.value = at('a');
  const refusal = new Error('refused');
  change.mockRejectedValue(refusal);
  const { slide, turn } = open('mira');

  await turn(1);

  expect(slide.value).toBe('a');
  expect(failed).toHaveBeenCalledExactlyOnceWith(refusal);
});

it('WRK-11 AK5: with somebody in the audience should not turn pages', async () => {
  state.value = at('a');

  await open('aylin').turn(1);

  expect(change).not.toHaveBeenCalled();
});

it('WRK-11 AK5: with the control gone should no longer turn pages', async () => {
  state.value = at('a');
  const { turn } = open('mira');
  mayControl.value = false;

  await turn(1);

  expect(change).not.toHaveBeenCalled();
});

it('WRK-11 AK5: with the end asked for should end it for everybody', async () => {
  state.value = at('a');

  await open('mira').end();

  expect(change).toHaveBeenCalledExactlyOnceWith({ presentation: null });
});
