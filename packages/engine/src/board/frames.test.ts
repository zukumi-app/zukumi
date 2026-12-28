import { afterEach, expect, it, vi } from 'vitest';
import { Frames } from './frames.ts';

const waiting = new Map<number, FrameRequestCallback>();

vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback) => {
  const id = waiting.size + 1;
  waiting.set(id, draw);
  return id;
});
vi.stubGlobal('cancelAnimationFrame', (id: number) => waiting.delete(id));

afterEach(() => {
  waiting.clear();
});

function nextPicture(time: number): void {
  const due = [...waiting.values()];
  waiting.clear();
  for (const draw of due) draw(time);
}

it('with several requests before a picture should draw once', () => {
  const draw = vi.fn<(time: number) => void>();
  const frames = new Frames(new AbortController().signal, draw);

  frames.request();
  frames.request();
  nextPicture(16);

  expect(draw.mock.calls).toEqual([[16]]);
});

it('with a request while the board is still being put together should draw the finished one', () => {
  const drawn: string[] = [];
  const parts: string[] = [];
  const frames = new Frames(new AbortController().signal, () => {
    drawn.push(parts.join(' '));
  });

  parts.push('canvas');
  frames.request();
  parts.push('picture');
  nextPicture(16);

  expect(drawn).toEqual(['canvas picture']);
});

it('with a request while drawing should draw another picture', () => {
  const times: number[] = [];
  const frames = new Frames(new AbortController().signal, (time) => {
    times.push(time);
    if (time === 16) frames.request();
  });

  frames.request();
  nextPicture(16);
  nextPicture(32);
  nextPicture(48);

  expect(times).toEqual([16, 32]);
});

it('with the board gone should draw nothing any more', () => {
  const draw = vi.fn<(time: number) => void>();
  const stop = new AbortController();
  const frames = new Frames(stop.signal, draw);

  frames.request();
  stop.abort();
  frames.request();
  nextPicture(16);

  expect(draw).not.toHaveBeenCalled();
});
