import type { Me, Preferences } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import * as routes from '../api/routes';
import { forgetSession, startSession } from '../session/session';

vi.mock('../api/routes');

const board = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const preferences = { language: 'en', colorScheme: 'system' } as Preferences;
const member = { role: 'member', board: null, preferences } as Me;
const guest = { role: 'link_guest', board, preferences } as Me;

const navigateTo = vi.fn((target: unknown) => target);
const targets = {
  setLanguage: vi.fn(async () => undefined),
  setColorScheme: vi.fn(),
  notKept: vi.fn(),
};

beforeEach(() => {
  vi.resetAllMocks();
  navigateTo.mockImplementation((target) => target);
  forgetSession();
  vi.stubGlobal('defineNuxtRouteMiddleware', (middleware: unknown) => middleware);
  vi.stubGlobal('navigateTo', navigateTo);
  vi.stubGlobal('usePreferences', () => ({ start: () => startSession(targets) }));
  return () => {
    vi.unstubAllGlobals();
  };
});

async function open(path: string, isPublic = false): Promise<unknown> {
  const { default: middleware } = await import('./session.global');
  const visit = middleware as unknown as (to: object) => Promise<unknown>;
  return visit({ path, fullPath: `${path}?from=mail`, meta: { isPublic } });
}

it('ZUG-02 AK5: with nobody signed in should lead to the sign-in and remember the page', async () => {
  vi.mocked(routes.loadMe).mockRejectedValue(new ApiError('signed_out'));

  const target = await open(`/boards/${board}`);

  expect(target).toEqual({
    path: '/sign-in',
    query: { returnTo: `/boards/${board}?from=mail` },
  });
});

it('with a server that does not answer should fail instead of asking to sign in', async () => {
  const error = new ApiError('unavailable');
  vi.mocked(routes.loadMe).mockRejectedValue(error);

  await expect(open('/')).rejects.toBe(error);
});

it('ZUG-02 AK7: with a public page should open it without a session', async () => {
  await open('/privacy', true);

  expect(routes.loadMe).not.toHaveBeenCalled();
});

it('ZUG-06: with a guest who opens another page should lead back to their only board', async () => {
  vi.mocked(routes.loadMe).mockResolvedValue(guest);

  const target = await open('/');

  expect(target).toBe(`/boards/${board}`);
});

it('ZUG-06: with a guest on their own board should let them stay', async () => {
  vi.mocked(routes.loadMe).mockResolvedValue(guest);

  expect(await open(`/boards/${board}`)).toBeUndefined();
});

it('with a member should open every page', async () => {
  vi.mocked(routes.loadMe).mockResolvedValue(member);

  expect(await open('/')).toBeUndefined();
});
