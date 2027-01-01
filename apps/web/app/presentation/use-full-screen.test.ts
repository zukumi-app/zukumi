import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, type EffectScope } from 'vue';
import { useFullScreen } from './use-full-screen';

/** A browser that answers when the test wants it to. */
class Page extends EventTarget {
  readonly fullscreenEnabled = true;
  fullscreenElement: object | null = null;
  answer = (): void => undefined;
  readonly documentElement = {
    requestFullscreen: (): Promise<void> =>
      new Promise((resolve) => {
        this.answer = () => {
          this.#show(this.documentElement);
          resolve();
        };
      }),
  };
  readonly exitFullscreen = vi.fn<() => Promise<void>>(() => {
    this.#show(null);
    return Promise.resolve();
  });

  #show(element: object | null): void {
    this.fullscreenElement = element;
    this.dispatchEvent(new Event('fullscreenchange'));
  }
}

let page: Page;
let scope: EffectScope;

beforeEach(() => {
  vi.useFakeTimers();
  page = new Page();
  vi.stubGlobal('document', page);
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 16));
  scope = effectScope();
  return () => {
    scope.stop();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  };
});

function open(): ReturnType<typeof useFullScreen> {
  const fullScreen = scope.run(useFullScreen);
  if (fullScreen === undefined) throw new Error('The scope has ended');
  return fullScreen;
}

/** Lets everything happen that does not need any time. */
const settle = () => vi.advanceTimersByTimeAsync(0);

it('WRK-11 AK5: with the slides over before the browser answers should not stay on the full screen', async () => {
  const { enter, exit } = open();
  enter();
  exit();

  page.answer();
  await settle();

  expect(page.fullscreenElement).toBeNull();
});

it('WRK-11 AK5: with the browser on the full screen before should leave it that way', async () => {
  page.fullscreenElement = page.documentElement;
  const { isOn, enter, exit } = open();
  enter();
  await settle();

  exit();
  await settle();

  expect(isOn.value).toBe(false);
  expect(page.exitFullscreen).not.toHaveBeenCalled();
});

it('WRK-11 AK5: with the full screen entered and left should bring the browser back', async () => {
  const { isOn, enter, exit } = open();
  enter();
  page.answer();
  await settle();

  exit();
  await settle();

  expect(isOn.value).toBe(false);
  expect(page.fullscreenElement).toBeNull();
});

it('WRK-11 AK4: with something to do after the full screen should wait until the page has its size', async () => {
  const { enter, exitBefore } = open();
  enter();
  page.answer();
  await settle();
  const run = vi.fn<() => void>();

  exitBefore(run);
  await settle();
  const early = run.mock.calls.length;
  await vi.advanceTimersByTimeAsync(32);

  expect(page.fullscreenElement).toBeNull();
  expect([early, run.mock.calls.length]).toEqual([0, 1]);
});

it('WRK-11 AK4: with the browser refusing to leave should still do what comes after', async () => {
  const { enter, exitBefore } = open();
  enter();
  page.answer();
  await settle();
  page.exitFullscreen.mockRejectedValueOnce(new TypeError('Not in full screen'));
  const run = vi.fn<() => void>();

  exitBefore(run);
  await vi.advanceTimersByTimeAsync(32);

  expect(run).toHaveBeenCalledOnce();
});

it('WRK-11 AK4: with something to do and no full screen should do it at once', () => {
  const run = vi.fn<() => void>();

  open().exitBefore(run);

  expect(run).toHaveBeenCalledOnce();
});
