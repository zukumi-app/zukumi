import type { Invitation, Joined } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { keptInviter } from './inviter';
import { keptInvitation } from './kept-invitation';
import { acceptInvitation, openInvitation } from './routes';
import { useOpenedInvitation, type OpenedInvitation } from './use-opened-invitation';

vi.mock('./routes');
vi.mock('./kept-invitation');

const ports = {
  hasLeft: () => false,
  prepare: vi.fn<() => Promise<void>>(),
  enter: vi.fn<(joined: Joined) => Promise<void>>(),
};

function invitationTo(
  boardName: string,
  you: 'unknown' | 'guest_of_this_link' | 'signed_in' = 'unknown',
  invitedBy = 'Mira',
): Invitation {
  return {
    state: 'open',
    boardName,
    invitedBy,
    right: 'edit',
    guests: 'allowed',
    defaultLanguage: 'en',
    you,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(keptInvitation).mockReturnValue('first');
});

interface BothLinks {
  readonly opened: OpenedInvitation;
  readonly first: PromiseWithResolvers<Invitation>;
  readonly loaded: Promise<unknown>;
}

/** The second link is there while the first one is still loading. */
function openBoth(): BothLinks {
  const first = Promise.withResolvers<Invitation>();
  vi.mocked(openInvitation).mockImplementation((token) =>
    token === 'first' ? first.promise : Promise.resolve(invitationTo('Second')),
  );
  const opened = useOpenedInvitation(ports);
  const loading = opened.load();
  vi.mocked(keptInvitation).mockReturnValue('second');
  return { opened, first, loaded: Promise.all([loading, opened.load()]) };
}

it('with the first of two links answered last should show and join the second', async () => {
  const { opened, first, loaded } = openBoth();
  first.resolve(invitationTo('First'));
  await loaded;
  const send = vi.fn<(token: string) => Promise<Joined>>().mockResolvedValue({ board: 'board' });

  await opened.join(send);

  expect(opened.invitation.value).toEqual(invitationTo('Second'));
  expect(send).toHaveBeenCalledExactlyOnceWith('second');
  expect(ports.enter).toHaveBeenCalledExactlyOnceWith({ board: 'board' });
});

it.each(['unknown', 'guest_of_this_link'] as const)(
  'ZUG-04 AK3: with the invitation accepted by somebody it calls %s should know whom to ask on the board',
  async (you) => {
    vi.mocked(openInvitation).mockResolvedValue(invitationTo('First', you, `Inviter of ${you}`));
    vi.mocked(acceptInvitation).mockResolvedValue({ board: 'board' });
    const opened = useOpenedInvitation(ports);
    await opened.load();

    await opened.join(() => Promise.resolve({ board: 'board' }));

    expect(ports.enter).toHaveBeenCalledExactlyOnceWith({ board: 'board' });
    expect(keptInviter()).toBe(`Inviter of ${you}`);
  },
);

it('with a guest of the first of two links should not enter its board', async () => {
  const { first, loaded } = openBoth();

  first.resolve(invitationTo('First', 'guest_of_this_link'));
  await loaded;

  expect(acceptInvitation).not.toHaveBeenCalled();
  expect(ports.enter).not.toHaveBeenCalled();
});

it('with the first of two links failing late should still show the second', async () => {
  const { opened, first, loaded } = openBoth();

  first.reject(new ApiError('not_found'));
  await loaded;

  expect(opened.invitation.value).toEqual(invitationTo('Second'));
});

it('with a second link opened while joining should show it instead of entering the first board', async () => {
  vi.mocked(openInvitation).mockImplementation((token) =>
    Promise.resolve(invitationTo(token === 'first' ? 'First' : 'Second')),
  );
  const opened = useOpenedInvitation(ports);
  await opened.load();
  const answer = Promise.withResolvers<Joined>();
  const joining = opened.join(() => answer.promise);
  vi.mocked(keptInvitation).mockReturnValue('second');
  await opened.load();

  answer.resolve({ board: 'board' });
  await joining;

  expect(ports.enter).not.toHaveBeenCalled();
  expect(opened.invitation.value).toEqual(invitationTo('Second'));
});

it('with a link that has ended meanwhile should ask for its state again', async () => {
  const ended: Invitation = { state: 'ended', contact: 'Mira' };
  vi.mocked(openInvitation)
    .mockResolvedValueOnce(invitationTo('First'))
    .mockResolvedValueOnce(ended);
  const opened = useOpenedInvitation(ports);
  await opened.load();

  await opened.join(() => Promise.reject(new ApiError('link_ended')));

  expect(opened.invitation.value).toEqual(ended);
  expect(opened.isBusy.value).toBe(false);
});

it('ZUG-06: with somebody signed in meanwhile should offer to join with that account', async () => {
  vi.mocked(openInvitation)
    .mockResolvedValueOnce(invitationTo('First'))
    .mockResolvedValueOnce(invitationTo('First', 'signed_in'));
  const opened = useOpenedInvitation(ports);
  await opened.load();

  await opened.join(() => Promise.reject(new ApiError('forbidden')));

  expect(opened.invitation.value).toEqual(invitationTo('First', 'signed_in'));
  expect(opened.problem.value).toBeNull();
  expect(ports.enter).not.toHaveBeenCalled();
});
