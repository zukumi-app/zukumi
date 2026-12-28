import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { countPictures, expirePictures, forgetPictures } from '../media/browser-pictures';
import {
  countHiddenNotes,
  expireHiddenNotes,
  forgetHiddenNotes,
} from '../rounds/expiring-hidden-notes';
import { openDatabase } from './browser-queue';
import { expireQueue } from './expire-queue';
import { countWaiting, expireKeptWork, forgetPerson } from './kept-work';
import { dropLastWrite, lastWrites } from './last-writes';

vi.mock('../media/browser-pictures');
vi.mock('../rounds/expiring-hidden-notes');
vi.mock('./browser-queue');
vi.mock('./expire-queue');
vi.mock('./last-writes');

const copy = { key: ['pia', 'board', 'queue', 'tab', 0] as const, value: {} };

beforeEach(() => {
  vi.stubGlobal('indexedDB', {});
  vi.mocked(lastWrites).mockReturnValue([copy]);
  vi.mocked(countPictures).mockResolvedValue(2);
  vi.mocked(countHiddenNotes).mockResolvedValue(3);
  vi.mocked(forgetPictures).mockResolvedValue();
  vi.mocked(forgetHiddenNotes).mockResolvedValue();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('ZUG-03 AK1: with the queue impossible to open should forget everything else and say that something is left', async () => {
  vi.mocked(openDatabase).mockRejectedValue(new Error('The disk is full'));

  const isForgotten = await forgetPerson('pia');

  expect(forgetPictures).toHaveBeenCalledExactlyOnceWith('pia');
  expect(forgetHiddenNotes).toHaveBeenCalledExactlyOnceWith('pia');
  expect(dropLastWrite).toHaveBeenCalledExactlyOnceWith(copy.key);
  expect(isForgotten).toBe(false);
});

it.each([
  ['the queue', () => vi.mocked(openDatabase).mockRejectedValue(new Error('No answer'))],
  ['the pictures', () => vi.mocked(countPictures).mockRejectedValue(new Error('No answer'))],
  ['the hidden notes', () => vi.mocked(countHiddenNotes).mockRejectedValue(new Error('No answer'))],
])(
  'ZUG-03 AK1: with %s not telling should not claim that nothing is waiting',
  async (_case, fail) => {
    vi.mocked(openDatabase).mockRejectedValue(new DOMException('Forbidden', 'SecurityError'));
    fail();

    expect(await countWaiting('pia')).toBeNull();
  },
);

it('ZUG-03 AK1: with a browser that keeps nothing should have nothing to forget and nothing waiting', async () => {
  vi.mocked(openDatabase).mockRejectedValue(new DOMException('Forbidden', 'SecurityError'));
  vi.mocked(countPictures).mockResolvedValue(0);
  vi.mocked(countHiddenNotes).mockResolvedValue(0);

  expect([await countWaiting('pia'), await forgetPerson('pia')]).toEqual([0, true]);
});

it('ZUS-05: with one storage that fails should still look through the others and name each board once', async () => {
  const [now, longAgo] = [Date.UTC(2026, 11, 25), Date.UTC(2026, 10, 1)];
  vi.mocked(expireQueue).mockRejectedValue(new Error('The disk is full'));
  vi.mocked(expirePictures).mockImplementation((expiry) => {
    expiry.hasToGo('pia', 'garden', { addedAt: longAgo });
    return Promise.resolve();
  });
  vi.mocked(expireHiddenNotes).mockImplementation((expiry) => {
    expiry.hasToGo('pia', 'garden', { at: longAgo });
    expiry.hasToGo('pia', 'tools', { at: longAgo });
    expiry.hasToGo('mira', 'other', { at: longAgo });
    return Promise.resolve();
  });

  expect(await expireKeptWork('pia', now)).toEqual(['garden', 'tools']);
});

it('ZUG-03 AK1: with a browser that never answers should say soon that it does not know', async () => {
  vi.useFakeTimers();
  vi.mocked(openDatabase).mockReturnValue(Promise.withResolvers<never>().promise);
  const counted = countWaiting('pia');

  await vi.advanceTimersByTimeAsync(2_000);
  vi.useRealTimers();

  expect(await counted).toBeNull();
});
