import type { BoardSharing } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { signedIn, somebody, personOf } from '../session/test-support';
import { copyWhenReady } from './clipboard';
import * as routes from './routes';
import { useBoardSharing, type LinkPerson } from './use-board-sharing';

vi.mock('./routes');
vi.mock('./clipboard');
vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('../session/test-support');
  return { currentMe };
});

const board = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const link = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';
const sharing: BoardSharing = {
  links: [],
  people: [],
  limits: { right: 'edit', days: 90 },
};
const choice = { right: 'view', expiresAt: '2026-12-30T12:00:00Z' } as const;
type ActiveLink = BoardSharing['links'][number];
/** As a server tells it that does not know the chosen right yet. */
const madeBefore: ActiveLink = {
  ...{ id: link, state: 'active', createdBy: personOf(), usedBy: 0 },
  ...{ viewOnlyFrom: null, unusedUntil: null },
  ...choice,
};
const made: ActiveLink = { ...madeBefore, chosenRight: choice.right };
const listed = (more: Partial<ActiveLink> = {}): BoardSharing => ({
  ...sharing,
  links: [{ ...made, ...more }],
});
/** What the browser gets to copy, or the failure it waits for. */
const lastCopied = () => vi.mocked(copyWhenReady).mock.lastCall?.[0];
const guest: LinkPerson = {
  person: personOf({ id: 'guest-1', name: 'Pia' }),
  right: 'view',
  link,
  withoutLink: 'none',
};

function signIn(id: string): void {
  signedIn.value = somebody(id);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('location', { origin: 'https://zukumi.test' });
  signIn('mira');
  vi.mocked(routes.loadSharing).mockResolvedValue(sharing);
  vi.mocked(routes.createLink).mockResolvedValue({ link: made, token: 'secret' });
  vi.mocked(copyWhenReady).mockResolvedValue(true);
  return () => {
    vi.unstubAllGlobals();
  };
});

it('ZUG-04 AK1: with a new link should show its address and that it was copied', async () => {
  const { create, fresh } = useBoardSharing(board);

  const isDone = await create(choice);

  expect(isDone).toBe(true);
  expect(fresh.value).toEqual({ address: 'https://zukumi.test/join#secret', isCopied: true });
});

it('ZUG-04 AK4: with the next change should no longer show the secret of the last link', async () => {
  const { create, revoke, fresh } = useBoardSharing(board);
  await create(choice);

  await revoke(link);

  expect(fresh.value).toBeNull();
});

it('with a second click while the first still runs should not create two links', async () => {
  vi.mocked(routes.createLink).mockReturnValue(Promise.withResolvers<never>().promise);
  const { create, isCopying } = useBoardSharing(board);
  void create(choice);

  const isDone = await create(choice);

  expect(isDone).toBe(false);
  expect(isCopying.value).toBe(true);
  await vi.waitFor(() => {
    expect(routes.createLink).toHaveBeenCalledOnce();
  });
});

it('ZUG-04 AK1: with the same choice again should copy the same link, also in another dialog', async () => {
  await useBoardSharing(board).create(choice);
  vi.mocked(routes.loadSharing).mockResolvedValue(listed());
  const { create, fresh } = useBoardSharing(board);

  await create({ ...choice, expiresAt: '2026-12-30T12:59:00Z' });

  expect(routes.createLink).toHaveBeenCalledOnce();
  expect(fresh.value).toEqual({ address: 'https://zukumi.test/join#secret', isCopied: true });
});

type Choice = Parameters<ReturnType<typeof useBoardSharing>['create']>[0];
const unsuitable: readonly (readonly [string, Partial<ActiveLink>, Choice])[] = [
  ['revoked meanwhile', { state: 'revoked' }, choice],
  ['replaced meanwhile', { state: 'replaced' }, choice],
  ['that allows something else now', { right: 'comment' }, choice],
  ['that is only lowered to the same right for now', { chosenRight: 'edit' }, choice],
  ['that ends much sooner', {}, { ...choice, expiresAt: '2026-12-30T13:01:00Z' }],
  ['that lasts longer than wanted', {}, { ...choice, expiresAt: '2026-12-30T11:59:00Z' }],
  ['that ends without viewing', {}, { ...choice, afterwards: 'view' }],
  ['that allows viewing afterwards', { viewOnlyFrom: choice.expiresAt }, choice],
];

it.each(unsuitable)(
  'ZUG-04: with a link %s should make a new one',
  async (_case, change, wanted) => {
    const { create } = useBoardSharing(board);
    await create(choice);
    vi.mocked(routes.loadSharing).mockResolvedValue(listed(change));

    await create(wanted);

    expect(routes.createLink).toHaveBeenCalledTimes(2);
  },
);

it('ZUG-04: with a server that does not tell the chosen right should make a new link', async () => {
  const { create } = useBoardSharing(board);
  await create(choice);
  vi.mocked(routes.loadSharing).mockResolvedValue({ ...sharing, links: [madeBefore] });

  await create(choice);

  expect(routes.createLink).toHaveBeenCalledTimes(2);
});

it('ZUG-04: with a link replaced should copy the new one again', async () => {
  vi.mocked(routes.replaceLink).mockResolvedValue({ link: made, token: 'next' });
  const { create, replace, fresh } = useBoardSharing(board);
  await replace(link);
  vi.mocked(routes.loadSharing).mockResolvedValue(listed());

  await create(choice);

  expect(routes.createLink).not.toHaveBeenCalled();
  expect(fresh.value?.address).toBe('https://zukumi.test/join#next');
});

it('ZUG-04 AK4: with somebody else signed in should not know the links of the person before', async () => {
  await useBoardSharing(board).create(choice);
  signIn('jonas');
  vi.mocked(routes.loadSharing).mockResolvedValue(listed());

  await useBoardSharing(board).create(choice);

  expect(routes.createLink).toHaveBeenCalledTimes(2);
});

it('ZUG-04: with a list that cannot be read should copy nothing and say why', async () => {
  const { create, fresh, problem } = useBoardSharing(board);
  await create(choice);
  const error = new ApiError('offline');
  vi.mocked(routes.loadSharing).mockRejectedValue(error);

  const isDone = await create(choice);

  expect(isDone).toBe(false);
  expect(problem.value).toBe(error);
  expect(fresh.value).toBeNull();
  await expect(lastCopied()).rejects.toBe(error);
  expect(routes.createLink).toHaveBeenCalledOnce();
});

it('ZUG-04 AK1: with the list still on its way should already have asked the browser to copy', () => {
  vi.mocked(routes.loadSharing).mockReturnValue(Promise.withResolvers<never>().promise);

  void useBoardSharing(board).create(choice);

  expect(copyWhenReady).toHaveBeenCalledOnce();
});

it('with a refusal should keep the reason and allow another attempt', async () => {
  const error = new ApiError('forbidden');
  vi.mocked(routes.revokeLink).mockRejectedValueOnce(error);
  const { revoke, problem, isBusy } = useBoardSharing(board);

  const isDone = await revoke(link);

  expect(isDone).toBe(false);
  expect(problem.value).toBe(error);
  expect(isBusy(link)).toBe(false);
});

it('ZUG-04: with a link changed should tell the server and load the list again', async () => {
  vi.mocked(routes.changeLink).mockResolvedValue(undefined);
  const { change, sharing: loaded } = useBoardSharing(board);
  vi.mocked(routes.loadSharing).mockResolvedValue(listed({ right: 'edit' }));

  const isDone = await change(link, { ...choice, right: 'edit' });

  expect(isDone).toBe(true);
  expect(routes.changeLink).toHaveBeenCalledWith(board, link, { ...choice, right: 'edit' });
  expect(loaded.value?.links[0]?.right).toBe('edit');
});

it('ZUG-04 AK4: with one link being revoked should still let the person copy and revoke others', async () => {
  const other = '1c7e4c1e-52a5-4c8f-8a55-7f6f3f6f9d10';
  vi.mocked(routes.revokeLink).mockReturnValueOnce(Promise.withResolvers<never>().promise);
  vi.mocked(routes.revokeLink).mockResolvedValue(undefined);
  const { create, revoke, isBusy } = useBoardSharing(board);
  void revoke(link);

  const done = await Promise.all([revoke(link), revoke(other), create(choice)]);

  expect(done).toEqual([false, true, true]);
  expect([isBusy(link), isBusy(other)]).toEqual([true, false]);
});

it('ZUG-04 AK4: with a link revoked should show that before the list has been loaded again', async () => {
  vi.mocked(routes.loadSharing).mockResolvedValueOnce(listed());
  vi.mocked(routes.revokeLink).mockResolvedValue(undefined);
  const { load, revoke, isBusy, sharing: loaded } = useBoardSharing(board);
  await load();
  vi.mocked(routes.loadSharing).mockReturnValue(Promise.withResolvers<never>().promise);

  void revoke(link);

  await vi.waitFor(() => {
    expect(loaded.value?.links[0]?.state).toBe('revoked');
  });
  expect(isBusy(link)).toBe(false);
});

it('ZUG-04 AK3: with a link revoked should tell that rights may have changed, but not if it is refused', async () => {
  const afterChange = vi.fn<() => void>();
  const { revoke } = useBoardSharing(board, afterChange);
  vi.mocked(routes.revokeLink).mockRejectedValueOnce(new ApiError('forbidden'));
  await revoke(link);
  const refused = afterChange.mock.calls.length;

  await revoke(link);

  expect([refused, afterChange.mock.calls.length]).toEqual([0, 1]);
});

it('with an older answer arriving last should keep the newer list', async () => {
  const older = Promise.withResolvers<BoardSharing>();
  vi.mocked(routes.loadSharing).mockReturnValueOnce(older.promise);
  vi.mocked(routes.loadSharing).mockResolvedValueOnce(listed({ state: 'revoked' }));
  const { load, sharing: loaded } = useBoardSharing(board);
  const first = load();
  await load();

  older.resolve(listed());
  await first;

  expect(loaded.value?.links[0]?.state).toBe('revoked');
});

it('ZUG-06 AK7: with a guest removed should name them, so that the dialog can warn', async () => {
  const { remove, removed } = useBoardSharing(board);

  await remove(guest);

  expect(routes.removeGuest).toHaveBeenCalledWith(board, 'guest-1');
  expect(removed.value).toEqual(guest);
});

it('with a server that offers no links should stay empty without a problem', async () => {
  vi.mocked(routes.loadSharing).mockRejectedValue(new ApiError('not_found'));
  const { load, sharing: loaded, problem } = useBoardSharing(board);

  await load();

  expect(loaded.value).toBeNull();
  expect(problem.value).toBeNull();
});
