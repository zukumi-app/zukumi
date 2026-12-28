import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import { actFor } from '../api/request';
import { uploadPicture } from './upload';

const board = '00000000-0000-4000-8000-000000000001';
const media = '00000000-0000-4000-8000-000000000002';
const stored = { id: media, width: 4, height: 2 };
const blob = new Blob(['x'], { type: 'image/png' });

/** Stands for the browser's request and lets a test answer it. */
class FakeCall {
  static last: FakeCall;
  readonly upload: { onprogress?: (event: { loaded: number; total: number }) => void } = {};
  readonly open = vi.fn();
  readonly setRequestHeader = vi.fn();
  readonly send = vi.fn();
  status = 0;
  responseText = '';
  onloadend: () => void = () => undefined;

  constructor() {
    FakeCall.last = this;
  }

  abort(): void {
    this.onloadend();
  }

  answer(status: number, body: string): void {
    this.status = status;
    this.responseText = body;
    this.onloadend();
  }
}

interface Started {
  readonly upload: ReturnType<typeof uploadPicture>;
  readonly onProgress: Mock<(share: number) => void>;
  readonly stop: AbortController;
}

function start(): Started {
  const onProgress = vi.fn<(share: number) => void>();
  const stop = new AbortController();
  const upload = uploadPicture(board, media, blob, { onProgress, signal: stop.signal });
  return { upload, onProgress, stop };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('XMLHttpRequest', FakeCall);
  return () => {
    actFor(null);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

it('OBJ-07 AK1: with a stored picture should return what the server knows of it', async () => {
  const { upload } = start();

  FakeCall.last.answer(201, JSON.stringify(stored));

  await expect(upload).resolves.toEqual(stored);
  expect(FakeCall.last.open).toHaveBeenCalledWith('PUT', `/api/boards/${board}/media/${media}`);
  expect(FakeCall.last.setRequestHeader).toHaveBeenCalledWith('content-type', 'image/png');
});

it('ZUG-03 AK2: with a picture should name the person the tab was loaded for', () => {
  actFor({ person: { id: media } });

  start();

  expect(FakeCall.last.setRequestHeader).toHaveBeenCalledWith('x-zukumi-person', media);
});

it('OBJ-07 AK1: with half of the bytes sent should report it', () => {
  const { onProgress } = start();

  FakeCall.last.upload.onprogress?.({ loaded: 50, total: 100 });

  expect(onProgress).toHaveBeenCalledExactlyOnceWith(0.5);
});

it.each([
  ['a full board', 507, problem(507, 'quota_exceeded'), 'quota_exceeded'],
  ['an entry without a server', 502, '<html>', 'unavailable'],
  ['no network', 0, '', 'offline'],
  ['an answer that breaks the contract', 201, '{}', 'unexpected'],
])('with %s should fail with a code of its own', async (_case, status, body, code) => {
  const { upload } = start();

  FakeCall.last.answer(status, body);

  await expect(upload).rejects.toMatchObject({ code });
});

it('with no sign of life should count as offline', async () => {
  const { upload } = start();
  const failure = expect(upload).rejects.toMatchObject({ code: 'offline' });

  await vi.advanceTimersByTimeAsync(30_000);

  await failure;
});

it('with a slow line should keep going as long as something moves', async () => {
  const { upload } = start();
  await vi.advanceTimersByTimeAsync(29_000);
  FakeCall.last.upload.onprogress?.({ loaded: 1, total: 100 });
  await vi.advanceTimersByTimeAsync(29_000);

  FakeCall.last.answer(201, JSON.stringify(stored));

  await expect(upload).resolves.toEqual(stored);
});

it('with the picture taken back should end the request', async () => {
  const { upload, stop } = start();

  stop.abort();

  await expect(upload).rejects.toMatchObject({ code: 'offline' });
});

function problem(status: number, code: string): string {
  return JSON.stringify({ type: 'about:blank', status, code, requestId: board });
}
