import { beforeEach, expect, it, vi } from 'vitest';
import { createTimeUpSound } from './time-up-sound';

const started = vi.fn<(at: number) => void>();
const resume = vi.fn<() => Promise<void>>();
const close = vi.fn<() => Promise<void>>();
const created = vi.fn<() => void>();
let state: AudioContextState;

class FakeNode {
  readonly gain = {
    setValueAtTime: () => undefined,
    linearRampToValueAtTime: () => undefined,
    exponentialRampToValueAtTime: () => undefined,
  };
  readonly start = started;
  readonly stop = () => undefined;
  connect<T>(target: T): T {
    return target;
  }
}

class FakeContext {
  readonly currentTime = 7;
  readonly destination = new FakeNode();
  readonly resume = resume;
  readonly close = close;
  constructor() {
    created();
  }
  get state(): AudioContextState {
    return state;
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  resume.mockResolvedValue();
  close.mockResolvedValue();
  state = 'running';
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('OscillatorNode', FakeNode);
  vi.stubGlobal('GainNode', FakeNode);
  return () => {
    vi.unstubAllGlobals();
  };
});

it('WRK-03 AK3: with the time over should play two tones one after the other', () => {
  createTimeUpSound().play();

  expect(started.mock.calls).toEqual([[7], [7.22]]);
});

it('WRK-03 AK3: with the first click should wake a sound that the browser holds back', () => {
  state = 'suspended';

  createTimeUpSound().unlock();

  expect(resume).toHaveBeenCalledOnce();
});

it('with a browser that refuses the sound should go on without it', () => {
  state = 'suspended';
  resume.mockRejectedValue(new DOMException('refused', 'NotAllowedError'));

  expect(() => {
    createTimeUpSound().play();
  }).not.toThrow();
});

it('with a board closed without any sound should not ask for one', () => {
  createTimeUpSound().close();

  expect(created).not.toHaveBeenCalled();
});

it('with a board closed after a sound should give the device back', () => {
  const sound = createTimeUpSound();
  sound.play();

  sound.close();

  expect(close).toHaveBeenCalledOnce();
});
