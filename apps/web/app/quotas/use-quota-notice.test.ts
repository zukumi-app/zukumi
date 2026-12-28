import type { BoardUsage } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { dismissNotices, notices } from '../notice/notices';
import { loadBoardUsage } from './routes';
import { useQuotaNotice } from './use-quota-notice';

vi.mock('./routes');

const usage: BoardUsage = {
  objects: { used: 100, limit: 20_000 },
  megabytes: { used: 1, limit: 500 },
  organization: 'free',
};
const texts = () => notices.value.map(({ text }) => text);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal(
    'useText',
    () => (key: string, values: Record<string, unknown>) =>
      [key, ...Object.values(values)].join(' '),
  );
  vi.stubGlobal('useFormats', () => ({ value: 'en-GB' }));
  return () => {
    dismissNotices();
    vi.unstubAllGlobals();
  };
});

it('VWC-06 AK1: with 80 % of the megabytes used should warn on the board and name both numbers', async () => {
  vi.mocked(loadBoardUsage).mockResolvedValue({ ...usage, megabytes: { used: 400, limit: 500 } });

  await useQuotaNotice()('board');

  expect(texts()).toEqual(['quota.megabytes.nearly_full 400 500']);
});

it.each([
  ['room for more', () => vi.mocked(loadBoardUsage).mockResolvedValue(usage)],
  ['no answer', () => vi.mocked(loadBoardUsage).mockRejectedValue(new Error('offline'))],
])('VWC-06 AK1: with %s should say nothing', async (_case, arrange) => {
  arrange();

  await useQuotaNotice()('board');

  expect(texts()).toEqual([]);
});
