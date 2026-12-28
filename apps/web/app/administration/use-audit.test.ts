import type { AuditEvent, Page } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { loadAudit } from './routes';
import { useAudit } from './use-audit';

vi.mock('./routes');

const everything = { action: null, actor: null };
const entry = (id: string): AuditEvent => ({
  id,
  at: '2026-12-01T12:00:00.000Z',
  actor: null,
  action: 'account.blocked',
  target: { type: 'board', id: null, person: null },
  about: null,
  before: null,
  after: null,
});
const page = (ids: string[], next: string | null = null): Page<AuditEvent> => ({
  items: ids.map(entry),
  next,
});

beforeEach(() => {
  vi.resetAllMocks();
});

it('VWC-01 AK4: with more entries than one page should wait for the request to load them', async () => {
  vi.mocked(loadAudit).mockResolvedValue(page(['1'], 'second'));
  const audit = useAudit();

  await audit.show(everything);

  expect(loadAudit).toHaveBeenCalledExactlyOnceWith(everything, null);
  expect(audit.hasMore.value).toBe(true);
});

it('VWC-01 AK2: with older entries requested should add them at the end', async () => {
  vi.mocked(loadAudit)
    .mockResolvedValueOnce(page(['1'], 'second'))
    .mockResolvedValueOnce(page(['2']));
  const audit = useAudit();
  await audit.show(everything);

  await audit.loadMore();

  expect(loadAudit).toHaveBeenLastCalledWith(everything, 'second');
  expect(audit.events.value).toEqual([entry('1'), entry('2')]);
  expect(audit.hasMore.value).toBe(false);
});

it('VWC-01 AK2: with another choice made meanwhile should ignore the late answer', async () => {
  const late = Promise.withResolvers<Page<AuditEvent>>();
  vi.mocked(loadAudit)
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(page(['2']));
  const audit = useAudit();
  const first = audit.show(everything);
  await audit.show({ action: 'account.blocked', actor: null });

  late.resolve(page(['1'], 'second'));
  await first;

  expect(audit.events.value).toEqual([entry('2')]);
  expect(audit.hasMore.value).toBe(false);
});

it('with a page that fails should go on from there with the next attempt', async () => {
  vi.mocked(loadAudit)
    .mockResolvedValueOnce(page(['1'], 'second'))
    .mockRejectedValueOnce(new ApiError('offline'))
    .mockResolvedValueOnce(page(['2']));
  const audit = useAudit();
  await audit.show(everything);
  await audit.loadMore();

  await audit.loadMore();

  expect(audit.events.value).toEqual([entry('1'), entry('2')]);
  expect(audit.problem.value).toBeNull();
});

it('VWC-01 AK2: with another choice made meanwhile should ignore a late failure as well', async () => {
  const late = Promise.withResolvers<Page<AuditEvent>>();
  vi.mocked(loadAudit)
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(page(['2']));
  const audit = useAudit();
  const first = audit.show(everything);
  await audit.show({ action: 'account.blocked', actor: null });

  late.reject(new ApiError('offline'));
  await first;

  expect(audit.problem.value).toBeNull();
  expect(audit.events.value).toEqual([entry('2')]);
});

it('VWC-01 AK4: with a second click while a page is loading should not look into the log twice', async () => {
  vi.mocked(loadAudit).mockResolvedValueOnce(page(['1'], 'second'));
  const audit = useAudit();
  await audit.show(everything);
  vi.mocked(loadAudit).mockReturnValue(Promise.withResolvers<never>().promise);
  void audit.loadMore();

  await audit.loadMore();

  expect(loadAudit).toHaveBeenCalledTimes(2);
});
