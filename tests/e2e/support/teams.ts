import { expect, type Page } from '@playwright/test';
import { board, persons, project, team, teamPlace, type MockApi } from '../mock-api.ts';

export const { mira, jonas, aylin } = persons;

export const boardInTeam = board(1, { name: 'Price list', place: teamPlace() });

export function answerTeam(api: MockApi, more = {}): MockApi {
  return api
    .boards(boardInTeam)
    .on('GET /api/teams', () => ({ body: { teams: [{ ...team, ...more }] } }))
    .on('GET /api/teams/*', () => ({ body: { ...team, ...more } }))
    .on('GET /api/teams/*/projects', () => ({ body: { projects: [project] } }))
    .on('GET /api/teams/*/members', () => ({
      body: {
        members: [
          { person: mira, role: 'owner' },
          { person: jonas, role: 'member' },
        ],
      },
    }));
}

export async function openTeam(page: Page): Promise<void> {
  await page.goto(`/teams/${team.id}`);
  await expect(page.getByRole('heading', { name: team.name, level: 1 })).toBeVisible();
}

export const many = Array.from({ length: 30 }, (_, index) => ({
  ...jonas,
  id: `00000000-0000-4000-9000-${String(index).padStart(12, '0')}`,
  name: `Person ${String(index).padStart(2, '0')}`,
}));

/** The first change waits for its answer until the test allows it. */
export async function holdFirst(page: Page, path: string): Promise<() => void> {
  const { promise: isAllowed, resolve: allow } = Promise.withResolvers<undefined>();
  await page.route(path, async (route) => {
    if (route.request().method() === 'PUT') await isAllowed;
    await route.fallback();
  });
  return () => {
    allow(undefined);
  };
}
