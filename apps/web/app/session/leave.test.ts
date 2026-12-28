import { beforeEach, expect, it, vi } from 'vitest';
import { forgetPerson } from '../connection/kept-work';
import { leaveAndForget } from './leave';
import { tellOtherTabs } from './other-tabs';
import { whenPersonLeaves } from './tab-memory';

vi.mock('../connection/kept-work');
vi.mock('./other-tabs');

const history = 'zukumi-history/pia/board';
const end = vi.fn(() => Promise.resolve(true));
const closeBoard = vi.fn(() => Promise.resolve());

function storageWith(entries: Record<string, string>): Record<string, unknown> {
  const storage: Record<string, unknown> = { ...entries };
  Object.defineProperty(storage, 'removeItem', {
    value: (key: string) => Reflect.deleteProperty(storage, key),
  });
  return storage;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('localStorage', storageWith({}));
  return () => {
    vi.unstubAllGlobals();
  };
});

it('ZUG-06 AK9, ZUG-03 AK1: with somebody leaving should end the session and forget the local data', async () => {
  const storage = storageWith({ [history]: 'steps', 'zukumi-history/mira/board': 'steps' });
  vi.stubGlobal('sessionStorage', storage);

  await leaveAndForget('pia', end, closeBoard);

  expect(end).toHaveBeenCalledOnce();
  expect(forgetPerson).toHaveBeenLastCalledWith('pia');
  expect(Object.keys(storage)).toEqual(['zukumi-history/mira/board']);
});

it('ZUG-06 AK9, ZUG-03 AK1: with a board that writes until it closes should leave nothing behind', async () => {
  const storage = storageWith({ [history]: 'steps' });
  vi.stubGlobal('sessionStorage', storage);
  let queue = ['a change'];
  vi.mocked(forgetPerson).mockImplementation(() => {
    queue = [];
    return Promise.resolve(true);
  });
  closeBoard.mockImplementation(() => {
    storage[history] = 'last steps';
    queue.push('the last change');
    return Promise.resolve();
  });

  await leaveAndForget('pia', end, closeBoard);

  expect(closeBoard).toHaveBeenCalledOnce();
  expect(queue).toEqual([]);
  expect(Object.keys(storage)).toEqual([]);
});

it('ZUG-06 AK9, ZUG-03 AK1: with a next page that does not load should have forgotten the data already and pass the failure on', async () => {
  const storage = storageWith({ [history]: 'steps' });
  vi.stubGlobal('sessionStorage', storage);
  closeBoard.mockRejectedValue(new Error('missing page'));

  await expect(leaveAndForget('pia', end, closeBoard)).rejects.toThrow('missing page');

  expect(forgetPerson).toHaveBeenCalledExactlyOnceWith('pia');
  expect(Object.keys(storage)).toEqual([]);
});

it('ZUG-03 AK1: with a next page that does not load should have emptied the memory of the tab already', async () => {
  vi.stubGlobal('sessionStorage', storageWith({}));
  const forget = vi.fn<() => void>();
  const stop = whenPersonLeaves(forget);
  closeBoard.mockImplementation(() => {
    expect(forget).toHaveBeenCalledOnce();
    return Promise.reject(new Error('missing page'));
  });

  await expect(leaveAndForget('pia', end, closeBoard)).rejects.toThrow('missing page');

  stop();
});

it('ZUG-03 AK1: with a board that remembers habits until it closes should leave none of them', async () => {
  const device = storageWith({ 'zukumi-palette': 'last used', 'zukumi-scheme': 'dark' });
  vi.stubGlobal('localStorage', device);
  vi.stubGlobal('sessionStorage', storageWith({}));
  closeBoard.mockImplementation(() => {
    device['zukumi-seen-vote'] = 'vote';
    return Promise.resolve();
  });

  await leaveAndForget('pia', end, closeBoard);

  expect(Object.keys(device)).toEqual(['zukumi-scheme']);
});

it('with no connection should keep everything, because the session goes on', async () => {
  const storage = storageWith({ [history]: 'steps' });
  const device = storageWith({ 'zukumi-palette': 'last used' });
  vi.stubGlobal('sessionStorage', storage);
  vi.stubGlobal('localStorage', device);
  end.mockRejectedValue(new Error('offline'));

  await expect(leaveAndForget('pia', end, closeBoard)).rejects.toThrow('offline');

  expect(closeBoard).not.toHaveBeenCalled();
  expect(forgetPerson).not.toHaveBeenCalled();
  expect([...Object.keys(storage), ...Object.keys(device)]).toEqual([history, 'zukumi-palette']);
});

it('ZUG-03 AK2: with somebody else signed in meanwhile should pass that on and still forget the own data', async () => {
  vi.stubGlobal('sessionStorage', storageWith({}));
  end.mockResolvedValue(false);

  const { answer: isEnded } = await leaveAndForget('pia', end, closeBoard);

  expect(isEnded).toBe(false);
  expect(forgetPerson).toHaveBeenLastCalledWith('pia');
});

it.each([true, false])(
  'ZUG-03 AK1: with everything gone after the board has closed being %s should pass that on',
  async (isGone) => {
    vi.stubGlobal('sessionStorage', storageWith({}));
    vi.mocked(forgetPerson).mockResolvedValueOnce(!isGone).mockResolvedValueOnce(isGone);

    const { isForgotten } = await leaveAndForget('pia', end, closeBoard);

    expect(isForgotten).toBe(isGone);
  },
);

it('ZUG-03 AK1: with the session ended should tell the other tabs', async () => {
  vi.stubGlobal('sessionStorage', storageWith({}));

  await leaveAndForget('pia', end, closeBoard);

  expect(tellOtherTabs).toHaveBeenCalledExactlyOnceWith('pia');
});

it('ZUG-03 AK1: with the session going on should tell the other tabs nothing', async () => {
  end.mockRejectedValue(new Error('offline'));

  await expect(leaveAndForget('pia', end, closeBoard)).rejects.toThrow('offline');

  expect(tellOtherTabs).not.toHaveBeenCalled();
});

it('ZUG-03 AK1: with a storage that never answers should close the board at once and say that something may be left', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('sessionStorage', storageWith({}));
  end.mockResolvedValue(true);
  vi.mocked(forgetPerson).mockReturnValue(Promise.withResolvers<never>().promise);

  const leaving = leaveAndForget('pia', end, closeBoard);
  await vi.advanceTimersByTimeAsync(0);
  const closed = closeBoard.mock.calls.length;
  await vi.advanceTimersByTimeAsync(2_000);
  vi.useRealTimers();

  expect(closed).toBe(1);
  expect(await leaving).toEqual({ answer: true, isForgotten: false });
});
