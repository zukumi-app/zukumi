import { expect } from '@playwright/test';
import { selectOption, test } from '../fixtures.ts';
import { team, teamPlace } from '../mock-api.ts';
import { jonas, aylin, boardInTeam, answerTeam } from '../support/teams.ts';

test('ZUG-12 AK1: with a board of a team should first say what the team may do', async ({
  quietPage,
  api,
}) => {
  answerTeam(api).on('GET /api/boards/*/access', () => ({
    body: { memberDefault: 'edit', memberCount: 2, entries: [] },
  }));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Share Price list' }).click();

  await expect(quietPage.getByRole('dialog')).toContainText(
    `Everyone in the team ${team.name} can edit.`,
  );
});

test('ZUG-12 AK2: with rights from everywhere should say next to each person where theirs comes from', async ({
  quietPage,
  api,
}) => {
  const sources = [
    ['administration', 'full', 'Administration'],
    ['team_role', 'full', 'Owner or admin of the team'],
    ['board_entry', 'edit', 'Added to this board'],
    ['project_entry', 'view', 'Added to the project'],
    ['link', 'comment', 'Joined with a link'],
    ['board_entry', 'none', 'Kept out, even with a link'],
  ] as const;
  const names = sources.map((_source, index) => `Person ${String(index)}`);
  answerTeam(api).on('GET /api/boards/*/access', () => ({
    body: {
      ...{ memberDefault: 'edit', memberCount: 2 },
      entries: sources.map(([source, right], index) => ({
        person: { ...jonas, id: jonas.id.replace(/..$/, `9${String(index)}`), name: names[index] },
        ...{ right, source, entry: source === 'board_entry' ? right : null },
      })),
    },
  }));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Share Price list' }).click();

  const list = quietPage.getByRole('list', { name: 'People with access' });
  for (const [index, [, , text]] of sources.entries()) {
    const row = list.getByRole('listitem').filter({ hasText: names[index] ?? '' });
    await expect(row).toContainText(text);
  }
});

test('ZUG-12 AK1: with a team and single people should name both before anything else', async ({
  quietPage,
  api,
}) => {
  const single = { right: 'comment', source: 'board_entry', entry: 'comment' };
  answerTeam(api).on('GET /api/boards/*/access', () => ({
    body: {
      ...{ memberDefault: 'edit', memberCount: 2 },
      entries: [
        { person: jonas, ...single },
        { person: aylin, ...single },
      ],
    },
  }));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Share Price list' }).click();

  await expect(quietPage.getByRole('dialog').getByRole('paragraph').first()).toHaveText(
    `Everyone in the team ${team.name} can edit. 2 people are listed individually.`,
  );
});

test('ZUG-10 AK5: with a board of another team should ask the administration for a reason', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .on('GET /api/boards/*', () => ({
      body: {
        ...{ id: boardInTeam['id'], name: 'Price list', place: teamPlace() },
        ...{ right: 'none', needsReason: true },
      },
    }))
    .on('POST /api/boards/*/reason', () => ({ status: 204 }));
  await quietPage.goto(`/boards/${String(boardInTeam['id'])}`);
  await selectOption(quietPage, 'Reason', 'Security incident');

  await quietPage.getByRole('button', { name: 'Open board' }).click();

  await expect
    .poll(() => api.requests.find(({ method }) => method === 'POST')?.body)
    .toEqual({ reason: 'security' });
});
