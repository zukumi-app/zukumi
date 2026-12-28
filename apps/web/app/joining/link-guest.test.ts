import { beforeEach, expect, it, vi } from 'vitest';
import * as routes from '../api/routes';
import { forgetSession, startSession } from '../session/session';
import { wayBackToBoard } from './link-guest';
import { meOf, preferencesOf } from '../session/test-support';

vi.mock('../api/routes');

const targets = {
  setLanguage: () => Promise.resolve(),
  setColorScheme: () => undefined,
  notKept: () => undefined,
};

async function signInWith(board: string | null): Promise<void> {
  vi.mocked(routes.loadMe).mockResolvedValue(
    meOf({ board, preferences: preferencesOf({ language: 'en' }) }),
  );
  await startSession(targets);
}

beforeEach(() => {
  vi.stubGlobal('navigator', { languages: ['en'] });
  forgetSession();
  return () => {
    vi.unstubAllGlobals();
  };
});

it('ZUG-06 AK2: with a guest on any other page should lead back to their board', async () => {
  await signInWith('tool-wall');

  expect(wayBackToBoard('/')).toBe('/boards/tool-wall');
  expect(wayBackToBoard('/boards/another')).toBe('/boards/tool-wall');
});

it('with a guest on their board should let them stay', async () => {
  await signInWith('tool-wall');

  expect(wayBackToBoard('/boards/tool-wall')).toBeNull();
});

it('with an account should not interfere', async () => {
  await signInWith(null);

  expect(wayBackToBoard('/')).toBeNull();
});
