import { expect, type Page } from '@playwright/test';
import {
  chooseWithin,
  clickObject,
  objectOn,
  openBoardPage,
  settledCenterOf,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';

test('ZFL-09 AK2: with a note protected by the owner should let nobody else change it', async ({
  signIn,
  baseURL,
}) => {
  const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
  const board = await createBoard(mira, baseURL, 'Protected', jonas);
  const page = await openBoardPage(mira, board);
  await writeNotes(page, 'Rules');
  const other = await openBoardPage(jonas, board);
  await clickObject(page, 'Note, Straw: Rules');

  await page
    .getByRole('toolbar', { name: 'Selected objects' })
    .getByRole('button', { name: 'More', exact: true })
    .click();
  await chooseWithin(page, 'More', 'Protect');

  await expect(objectOn(other, /Rules.*Protected/)).toBeVisible();
  await clickObject(other, /Rules.*Protected/);
  const bar = other.getByRole('toolbar', { name: 'Selected objects' });
  await expect(bar).toContainText('Only people with full access can change this');
  await expect(bar.getByRole('button', { name: 'Unlock' })).toHaveCount(0);
  await expectAccessible(other);
  await other.keyboard.press('Delete');
  await expect(objectOn(other, /Rules/)).toHaveCount(1);
});

test('ZFL-09 AK1, AK2: with full access and a protected note that is locked should say how to delete it', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Locked'));
  await writeNotes(page, 'Rules');
  const bar = page.getByRole('toolbar', { name: 'Selected objects' });
  await clickObject(page, 'Note, Straw: Rules');
  await bar.getByRole('button', { name: 'More', exact: true }).click();
  await chooseWithin(page, 'More', 'Protect');
  await bar.getByRole('button', { name: 'Lock', exact: true }).click();
  const unlock = bar.getByRole('button', { name: 'Unlock' });

  await expect(unlock.getByText('Unlock')).toBeVisible();
  await expect(bar).toContainText('Protected');
  await expect(bar).not.toContainText('Only people with full access');
  await objectOn(page, /Rules/).focus();
  await page.keyboard.press('Delete');
  await expect(page.getByText('This is locked. Unlock it to delete it.')).toBeVisible();
  await expect(objectOn(page, /Rules/)).toHaveCount(1);
  await unlock.click();
  await objectOn(page, /Rules/).focus();
  await page.keyboard.press('Delete');

  await expect(objectOn(page, /Rules/)).toHaveCount(0);
});

test('ZFL-09 AK3: with a protected note and the right to edit should still react, comment and vote', async ({
  signIn,
  baseURL,
}) => {
  const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
  const board = await createBoard(mira, baseURL, 'Protected', jonas);
  const page = await openBoardPage(mira, board);
  await writeNotes(page, 'Rules');
  const bar = (of: Page) => of.getByRole('toolbar', { name: 'Selected objects' });
  await clickObject(page, 'Note, Straw: Rules');
  await bar(page).getByRole('button', { name: 'More', exact: true }).click();
  await chooseWithin(page, 'More', 'Protect');
  const other = await openBoardPage(jonas, board);
  await clickObject(other, /Rules.*Protected/);
  await expect(bar(other)).toContainText('Only people with full access can change this');

  await bar(other).getByRole('button', { name: 'React' }).click();
  await other.getByRole('button', { name: 'Heart' }).click();
  await expect(page.getByText('❤️ 1')).toBeVisible();
  await expectAccessible(other, true);
  await other.keyboard.press('Escape');
  await other.keyboard.press('c');
  const card = other.getByRole('dialog', { name: /comment/i });
  await expect(card.getByRole('textbox')).toBeFocused();
  await other.keyboard.type('Agreed');
  await card.getByRole('button', { name: 'Send' }).click();
  await expect(card.getByRole('log')).toContainText('Agreed');
  await other.keyboard.press('Escape');
  const vote = await mira.request.post(`/api/boards/${board}/votes`, {
    data: {
      question: 'Keep them?',
      perPerson: 1,
      perObject: 1,
      guestsMayVote: false,
      frame: null,
      durationMs: null,
      endsAt: null,
    },
    headers: { origin: baseURL ?? '' },
  });
  expect(vote.status()).toBe(201);
  await clickObject(other, /Rules.*Protected/);
  await other
    .getByRole('toolbar', { name: 'Vote' })
    .getByRole('button', { name: 'Give a vote' })
    .click();

  await expect(objectOn(other, /Rules.*1 vote from you$/)).toBeVisible();
});

test('ZFL-09 AK2: with the protection removed should let everybody change the note again', async ({
  signIn,
  baseURL,
}) => {
  const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
  const board = await createBoard(mira, baseURL, 'Released', jonas);
  const page = await openBoardPage(mira, board);
  await writeNotes(page, 'Rules');
  const more = page
    .getByRole('toolbar', { name: 'Selected objects' })
    .getByRole('button', { name: 'More', exact: true });
  await clickObject(page, 'Note, Straw: Rules');
  await more.click();
  await chooseWithin(page, 'More', 'Protect');
  await more.click();

  await chooseWithin(page, 'More', 'Remove protection');

  const other = await openBoardPage(jonas, board);
  await clickObject(other, 'Note, Straw: Rules');
  await other.keyboard.press('Delete');
  await expect(objectOn(page, /Rules/)).toHaveCount(0);
});

test('ZFL-09 AK2: with something protected in a frame should keep the frame and say why', async ({
  signIn,
  baseURL,
}) => {
  const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
  const board = await createBoard(mira, baseURL, 'Anchored', jonas);
  const page = await openBoardPage(mira, board);
  await writeNotes(page, 'Rules');
  await clickObject(page, 'Note, Straw: Rules');
  const more = page
    .getByRole('toolbar', { name: 'Selected objects' })
    .getByRole('button', { name: 'More', exact: true });
  await more.click();
  await chooseWithin(page, 'Arrange', 'Frame around selection');
  await page.keyboard.type('Agreed');
  await page.keyboard.press('Escape');
  await clickObject(page, 'Note, Straw: Rules');
  await more.click();
  await chooseWithin(page, 'More', 'Protect');
  const other = await openBoardPage(jonas, board);
  await expect(objectOn(other, /Rules.*Protected/)).toBeVisible();

  // Only its edge and its title belong to the frame itself.
  const center = await settledCenterOf(objectOn(other, 'Frame: Agreed'));
  const { width = 0 } = (await objectOn(other, 'Frame: Agreed').boundingBox()) ?? {};
  await other.mouse.click(center.x - width / 2, center.y);

  const bar = other.getByRole('toolbar', { name: 'Selected objects' });
  await expect(bar).toContainText('Holds something protected');
  await other.keyboard.press('Delete');
  await expect(other.getByText(/^This stays here because/)).toBeVisible();
  await expect(objectOn(other, 'Frame: Agreed')).toHaveCount(1);
});
