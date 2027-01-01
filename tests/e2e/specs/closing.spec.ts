import { expect, type BrowserContext } from '@playwright/test';
import { drawFrame, giveCardToJonas, objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { objectsIn, textIn } from '../answers.ts';
import { begin } from '../support/rounds.ts';

/** Lets the person vote for the only note of the board and ends the vote. */
async function voteForNote(
  context: BrowserContext,
  baseURL: string | undefined,
  board: string,
): Promise<void> {
  const headers = { origin: baseURL ?? '' };
  const root = `/api/boards/${board}`;
  let note = '';
  // It is on the screen before the server has it.
  await expect
    .poll(async () => {
      const objects = await objectsIn(await context.request.get(`${root}/document`));
      note = objects.find(({ kind }) => kind === 'note')?.id ?? '';
      return note;
    })
    .not.toBe('');
  const started = await context.request.post(`${root}/votes`, {
    data: {
      ...{ question: 'What comes first?', perPerson: 3, perObject: 1, guestsMayVote: false },
      ...{ frame: null, durationMs: null, endsAt: null },
    },
    headers,
  });
  const id = await textIn(started, 'id');
  const vote = `${root}/votes/${id}`;
  const given = await context.request.put(`${vote}/choices/${note}`, {
    data: { votes: 1 },
    headers,
  });
  const closed = await context.request.post(`${vote}/close`, { headers });
  expect([started.status(), given.status(), closed.status()]).toEqual([201, 200, 200]);
}

if (needsServer) {
  test('WRK-12 AK2: with a workshop to finish should show the chosen notes and the next steps with who takes care of them', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Summary', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    await drawFrame(page, { x: 200, y: 420, title: 'Ideas' });
    const other = await openBoardPage(jonas, board);
    await giveCardToJonas(page);
    await expect(objectOn(other, /Buy seeds.*Jonas/)).toHaveCount(1);
    await expect(objectOn(other, /Paint/)).toHaveCount(1);
    await voteForNote(mira, baseURL, board);
    const dialog = page.getByRole('dialog', { name: 'Finish workshop' });
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();

    await page.getByRole('button', { name: 'Finish workshop' }).click();

    await expect(dialog.getByRole('heading', { level: 3 })).toHaveText([
      'What comes first?',
      'Keep the result',
    ]);
    await expect(dialog.getByRole('heading', { level: 4 })).toHaveText([
      'What matters most to us',
      'What happens next',
    ]);
    await expect(dialog.getByRole('listitem')).toHaveText([
      /Paint\s*1 vote/,
      /Buy seeds\s*Jonas Perlich · no date/,
    ]);
    await expectAccessible(page, true);
  });

  test('WRK-12 AK2: with the result put on the board should show it to everybody', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Sheet', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    const other = await openBoardPage(jonas, board);
    await giveCardToJonas(page);
    await expect(objectOn(other, /Paint/)).toHaveCount(1);
    await voteForNote(mira, baseURL, board);
    const dialog = page.getByRole('dialog', { name: 'Finish workshop' });
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Finish workshop' }).click();

    await dialog.getByRole('button', { name: 'Put on the board' }).click();

    await expect(dialog.getByRole('status').filter({ hasText: 'on the board now' })).toBeVisible();
    await expect(objectOn(other, /What comes first/)).toHaveCount(1);
    await expect(objectOn(other, /Buy seeds.*no date.*Jonas/)).toHaveCount(1);
  });

  test('WRK-04 AK14: with Incognito begun while the result is open should name nobody on it any more', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Names', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    const other = await openBoardPage(jonas, board);
    await expect(objectOn(other, /Paint/)).toHaveCount(1);
    await giveCardToJonas(page);
    await voteForNote(mira, baseURL, board);
    const leading = await openBoardPage(mira, board);
    const dialog = page.getByRole('dialog', { name: 'Finish workshop' });
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Finish workshop' }).click();
    await expect(dialog.getByRole('listitem').filter({ hasText: 'Buy seeds' })).toContainText(
      'Jonas Perlich',
    );

    await begin(leading);

    await expect(dialog.getByRole('listitem').filter({ hasText: 'Buy seeds' })).toBeVisible();
    await expect(dialog).not.toContainText('Jonas');
  });

  test('WRK-12 AK2: with the access taken away while the result is open should close it and tell so', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Ended', jonas);
    const page = await openBoardPage(jonas, board);
    await writeNotes(page, 'Paint');
    await voteForNote(jonas, baseURL, board);
    const dialog = page.getByRole('dialog', { name: 'Finish workshop' });
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Finish workshop' }).click();
    await expect(dialog).toContainText('Paint');

    await mira.request.delete(`/api/boards/${board}/access/${await idOf(jonas)}`, {
      headers: { origin: baseURL ?? '' },
    });

    await expect(page.getByRole('alertdialog')).toBeFocused();
    await expect(dialog).toHaveCount(0);
  });
}
