import { expect, type BrowserContext } from '@playwright/test';
import { drawFrame, giveCardToJonas, objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createAssigningBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

/** Lets the person vote for the only note of the board and ends the vote. */
async function voteForNote(
  context: BrowserContext,
  baseURL: string | undefined,
  board: string,
): Promise<void> {
  const headers = { origin: baseURL ?? '' };
  const root = `/api/boards/${board}`;
  const { objects } = (await (await context.request.get(`${root}/document`)).json()) as {
    objects: { id: string; kind: string }[];
  };
  const note = objects.find(({ kind }) => kind === 'note')?.id ?? '';
  const started = await context.request.post(`${root}/votes`, {
    data: {
      ...{ question: 'What comes first?', perPerson: 3, perObject: 1, guestsMayVote: false },
      ...{ frame: null, durationMs: null, endsAt: null },
    },
    headers,
  });
  const { id } = (await started.json()) as { id: string };
  const vote = `${root}/votes/${id}`;
  const given = await context.request.put(`${vote}/choices/${note}`, {
    data: { votes: 1 },
    headers,
  });
  const closed = await context.request.post(`${vote}/close`, { headers });
  expect([started.status(), given.status(), closed.status()]).toEqual([201, 200, 200]);
}

if (needsServer) {
  test('WRK-12 AK2: with a workshop to finish should list frames, ranking and cards with who takes care of them', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createAssigningBoard(mira, baseURL, 'Summary', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    await drawFrame(page, 200, 420, 'Ideas');
    const other = await openBoardPage(jonas, board);
    await giveCardToJonas(page);
    await expect(objectOn(other, /Buy seeds.*Jonas/)).toHaveCount(1);
    await expect(objectOn(other, /Paint/)).toHaveCount(1);
    await voteForNote(mira, baseURL, board);
    const dialog = page.getByRole('dialog', { name: 'Finish workshop' });
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();

    await page.getByRole('button', { name: 'Finish workshop' }).click();

    await expect(dialog.getByRole('heading', { level: 3 })).toContainText([
      'Frames',
      'Ranking',
      'Cards',
    ]);
    await expect(dialog.getByRole('listitem')).toHaveText([
      /^Ideas, \d+ texts?$/,
      '1. Paint, 1 vote',
      'Buy seeds, assigned to Jonas Perlich',
    ]);
    await expectAccessible(page, true);
  });
}
