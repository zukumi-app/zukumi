import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import { ApiError } from '../api/request';
import { runInBackground, sayWhile, type BackgroundJob } from './in-background';
import { dismissNotice, dismissNotices, notices } from './notices';
import { signedIn, somebody } from '../session/test-support';

vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

const texts = (): string[] => notices.value.map(({ text }) => text);

function signIn(id: string): void {
  signedIn.value = somebody(id);
}

/** Like the button at the notice, which goes with it. */
function pressAction(): void {
  const [notice] = notices.value;
  if (notice === undefined) throw new Error('Nothing to press');
  dismissNotice(notice.id);
  notice.action?.run();
}

interface HeldJob {
  readonly wanted: BackgroundJob<string>;
  readonly work: Mock<BackgroundJob<string>['work']>;
  readonly resolve: (name: string) => void;
  readonly reject: (reason: unknown) => void;
}

/** A job that ends when the test says so. */
function job(): HeldJob {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const work = vi.fn<BackgroundJob<string>['work']>(() => promise);
  const wanted: BackgroundJob<string> = {
    ...{ working: 'Working', work, retry: 'Again' },
    done: (name) => ({ text: `Done: ${name}` }),
    failed: (error) => `Failed: ${String(error)}`,
  };
  return { wanted, work, resolve, reject };
}

beforeEach(() => {
  vi.useFakeTimers();
  signIn('mira');
  return () => {
    for (const { id } of notices.value) dismissNotice(id);
    vi.useRealTimers();
  };
});

it('with a fast answer should only say how it ended', async () => {
  const { wanted, resolve } = job();
  const running = runInBackground(wanted);
  await vi.advanceTimersByTimeAsync(200);
  const meanwhile = texts();

  resolve('Plan');
  await running;

  expect([meanwhile, texts()]).toEqual([[], ['Done: Plan']]);
});

it('with an answer that takes long should say so until it is there', async () => {
  const { wanted, resolve } = job();
  const running = runInBackground(wanted);
  await vi.advanceTimersByTimeAsync(20_000);
  const meanwhile = texts();

  resolve('Plan');
  await running;

  expect([meanwhile, texts()]).toEqual([['Working'], ['Done: Plan']]);
});

it('with progress should name the latest, also what happened before the notice', async () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  let say: (progress: string) => void = () => undefined;
  const running = sayWhile('Working', (tell) => {
    say = tell;
    say('1 of 3');
    return promise;
  });
  await vi.advanceTimersByTimeAsync(400);
  const first = texts();

  say('2 of 3');

  expect([first, texts()]).toEqual([['1 of 3'], ['2 of 3']]);
  resolve(undefined);
  await running;
  expect(texts()).toEqual([]);
});

it('with a failure should keep the reason in view and do the same once more on demand', async () => {
  const { wanted, work } = job();
  work.mockRejectedValueOnce('full').mockResolvedValueOnce('Plan');
  await runInBackground(wanted);
  await vi.advanceTimersByTimeAsync(60_000);
  const failed = texts();

  pressAction();
  await vi.advanceTimersByTimeAsync(0);

  expect(failed).toEqual(['Failed: full']);
  expect(texts()).toEqual(['Done: Plan']);
  expect(work).toHaveBeenCalledTimes(2);
});

it('BRD-06 AK3: with the board closed before everything was saved should say so without offering the same again', async () => {
  const { wanted, work } = job();
  work.mockRejectedValue(new ApiError('board_closed'));

  await runInBackground(wanted);
  dismissNotices();

  expect(notices.value).toEqual([
    expect.objectContaining({ text: 'Failed: ApiError: board_closed', stays: true }),
  ]);
  expect(notices.value[0]?.action).toBeUndefined();
});

it('with the board closed meanwhile should still say how it ended', async () => {
  const { wanted, resolve } = job();
  const running = runInBackground(wanted);
  await vi.advanceTimersByTimeAsync(400);
  dismissNotices();
  const afterClosing = texts();

  resolve('Plan');
  await running;
  dismissNotices();

  expect([afterClosing, texts()]).toEqual([[], ['Done: Plan']]);
});

it.each(['resolve', 'reject'] as const)(
  'with somebody else signed in meanwhile should tell them nothing (%s)',
  async (end) => {
    const started = job();
    const running = runInBackground(started.wanted);
    signIn('jonas');

    started[end]('Plan');
    await running;

    expect(texts()).toEqual([]);
  },
);

it('ZUG-03 AK1: with "Try again" pressed after somebody else has signed in should start nothing', async () => {
  const { wanted, work } = job();
  work.mockRejectedValue('full');
  await runInBackground(wanted);
  signIn('jonas');

  pressAction();
  await vi.advanceTimersByTimeAsync(400);

  expect(work).toHaveBeenCalledOnce();
  expect(texts()).toEqual([]);
});

it('ZUG-03 AK1: with work still going on after the person has signed out should not name it', async () => {
  const running = job();
  void runInBackground(running.wanted);
  signedIn.value = null;

  await vi.advanceTimersByTimeAsync(1_000);

  expect(texts()).toEqual([]);
});
