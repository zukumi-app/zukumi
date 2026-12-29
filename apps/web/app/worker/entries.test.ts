import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const answers = vi.fn<(answer: unknown) => void>();
const reported = vi.fn<(error: unknown) => void>();

beforeEach(() => {
  vi.resetModules();
  answers.mockReset();
  vi.stubGlobal('reportError', reported);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('with the worker for files loaded should say that it is ready', async () => {
  vi.stubGlobal('self', { postMessage: answers });

  await import('./files.worker');

  expect(answers).toHaveBeenCalledExactlyOnceWith({ type: 'ready' });
});

it('with the worker for drawings loaded should say that it is ready', async () => {
  vi.stubGlobal('FontFaceSet', Set);
  vi.stubGlobal('self', { postMessage: answers, fonts: new Set() });

  await import('./drawing.worker');

  expect(answers).toHaveBeenCalledExactlyOnceWith({ type: 'ready' });
});

it('with a browser that keeps fonts from workers should fail before anything is handed over', async () => {
  vi.stubGlobal('FontFaceSet', Set);
  vi.stubGlobal('self', { postMessage: answers });

  await expect(import('./drawing.worker')).rejects.toThrow('keeps fonts from workers');

  expect(answers).not.toHaveBeenCalled();
});

it('with a browser that has workers should start the one for files and a module', async () => {
  const made = vi.fn<(address: URL, options: WorkerOptions) => void>(() => {
    throw new DOMException('Refused', 'SecurityError');
  });
  vi.stubGlobal('Worker', made);
  const { runFileJob } = await import('./run-file-job');

  const { content } = await runFileJob('readClip', { content: '', items: [] });

  expect(content).toBeNull();
  expect(made.mock.lastCall?.[0].pathname).toMatch(/files\.worker/);
  expect(made.mock.lastCall?.[1]).toEqual({ type: 'module' });
});
