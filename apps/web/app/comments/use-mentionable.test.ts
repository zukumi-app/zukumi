import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import * as accessRoutes from '../access/routes';
import * as api from '../api/routes';
import * as routes from './routes';
import { jonas, mira } from './test-support';
import { useMentionable } from './use-mentionable';

vi.mock('../access/routes');
vi.mock('../api/routes');
vi.mock('./routes');
const access = vi.mocked(accessRoutes);
const accounts = vi.mocked(api);
const server = vi.mocked(routes);

const ada = { id: 'ada', name: 'Ada Probe', color: 'olive', label: null } as const;

beforeEach(() => {
  vi.resetAllMocks();
  server.loadMentionable.mockResolvedValue([jonas]);
  accounts.loadPersons.mockResolvedValue([mira, jonas, ada]);
  access.inviteToBoard.mockResolvedValue({ person: ada, right: 'comment' });
});

const forMira = (mayInvite: boolean) =>
  useMentionable('board', { own: () => mira.id, mayInvite: () => mayInvite, present: () => [ada] });

it('ZUS-08 AK1: with the right to share should also offer those without access', async () => {
  const mentionable = forMira(true);

  await mentionable.load();

  expect(mentionable.people.value).toEqual([jonas]);
  expect(mentionable.outsiders.value).toEqual([ada]);
});

it('ZUS-08 AK1: without the right to share should not ask for anybody else', async () => {
  const mentionable = forMira(false);

  await mentionable.load();

  expect(mentionable.outsiders.value).toEqual([]);
  expect(accounts.loadPersons).not.toHaveBeenCalled();
});

it('ZUS-08 AK1: with somebody invited should give the right to comment and offer them', async () => {
  const mentionable = forMira(true);
  await mentionable.load();

  await mentionable.invite(ada);

  expect(access.inviteToBoard).toHaveBeenCalledExactlyOnceWith('board', {
    person: 'ada',
    right: 'comment',
  });
  expect(mentionable.people.value).toEqual([jonas, ada]);
  expect(mentionable.outsiders.value).toEqual([]);
});

it('with no answer from the server should offer those who are here', async () => {
  server.loadMentionable.mockRejectedValue(new ApiError('offline'));
  const mentionable = forMira(false);

  await mentionable.load();

  expect(mentionable.people.value).toEqual([ada]);
});

it('ZUS-08 AK1: with no answer from the server should call nobody an outsider', async () => {
  server.loadMentionable.mockRejectedValue(new ApiError('offline'));
  const mentionable = forMira(true);

  await mentionable.load();

  expect(mentionable.outsiders.value).toEqual([]);
});

it('ZUG-05 AK3: with a higher right given meanwhile should offer the person like anybody else', async () => {
  const mentionable = forMira(true);
  await mentionable.load();
  access.inviteToBoard.mockResolvedValue({ person: ada, right: 'edit' });

  await mentionable.invite(ada);

  expect(mentionable.people.value).toEqual([jonas, ada]);
});

it('ZUS-08 AK1: with somebody excluded from the board should not let them in', async () => {
  const mentionable = forMira(true);
  await mentionable.load();
  access.inviteToBoard.mockResolvedValue({ person: ada, right: 'none' });

  const inviting = mentionable.invite(ada);

  await expect(inviting).rejects.toMatchObject({ code: 'forbidden' });
  expect(mentionable.people.value).toEqual([jonas]);
});
