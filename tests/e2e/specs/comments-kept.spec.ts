import { expect } from '@playwright/test';
import { clickObject, openBoardPage } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { commentTool, card, pins, commentOnNote, putComment, words } from '../support/comments.ts';

if (needsServer) {
  test('ZUS-07 AK3: with the note deleted while somebody writes a reply should keep the text', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Tool wall', aylin);
    const page = await openBoardPage(mira, board);
    await commentOnNote(page, 'Who has the key?');
    const other = await openBoardPage(aylin, board);
    await pins(other).click();
    await card(other)
      .getByRole('textbox', { name: 'Write a reply' })
      .fill('I will ask on Saturday');
    await page.keyboard.press('Escape');
    await clickObject(page, /Repair corner/);

    await page.keyboard.press('Delete');

    await expect(card(other).getByRole('textbox', { name: 'Write a comment' })).toHaveValue(
      'I will ask on Saturday',
    );
    await expect(other.getByText(/^Someone deleted the comment/)).toBeVisible();
  });

  test('ZUS-07 AK3: with the card closed while changing a comment should still have the text', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(mira, board);
    await pins(page).click();
    await card(page)
      .getByRole('button', { name: /^Options for the comment/ })
      .click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await card(page).getByRole('textbox', { name: 'Edit' }).fill('Is Sunday fine?');
    await card(page).getByRole('button', { name: 'Close' }).click();

    await pins(page).click();

    await expect(card(page).getByRole('textbox', { name: 'Edit' })).toHaveValue('Is Sunday fine?');
  });

  test('ZUS-07 AK1: with the page loaded again should put begun texts back until they are sent', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(mira, board);
    const reply = card(page).getByRole('textbox', { name: 'Write a reply' });
    const comment = card(page).getByRole('textbox', { name: 'Write a comment' });
    await pins(page).click();
    await reply.fill('Saturday works');
    await page.keyboard.press('Escape');
    await commentTool(page).click();
    await page.mouse.click(400, 500);
    await comment.fill('Who has the key?');

    await page.reload();
    await pins(page).click();
    await expect(reply).toHaveValue('Saturday works');
    await page.keyboard.press('Escape');
    await commentTool(page).click();
    await page.mouse.click(400, 500);
    await expect(comment).toHaveValue('Who has the key?');
    await card(page).getByRole('button', { name: 'Send' }).click();
    await expect(card(page).getByRole('log')).toContainText('Who has the key?');

    const kept = await page.evaluate(() => Object.values(sessionStorage).join(' '));
    expect(kept).toContain('Saturday works');
    expect(kept).not.toContain('Who has the key?');
  });

  test('ZUS-07 AK1: with the person signed out should leave no begun text in the tab', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await commentTool(page).click();
    await page.mouse.click(400, 500);
    await card(page).getByRole('textbox', { name: 'Write a comment' }).fill('Who has the key?');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /settings and sign out/ }).click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(/sign-in/);

    expect(await page.evaluate(() => Object.values(sessionStorage).join(' '))).not.toContain(
      'Who has the key?',
    );
  });

  test('ZUG-03 AK1: with the person signed out in another tab should leave no begun text and close the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await commentTool(page).click();
    await page.mouse.click(400, 500);
    await card(page).getByRole('textbox', { name: 'Write a comment' }).fill('Who has the key?');
    const kept = () => page.evaluate(() => Object.values(sessionStorage).join(' '));
    // Otherwise the end would prove nothing.
    await expect.poll(kept).toContain('Who has the key?');
    const other = await mira.newPage();
    await other.goto('/');
    await other.getByRole('button', { name: /settings and sign out/ }).click();

    await other.getByRole('button', { name: 'Sign out', exact: true }).click();

    await expect(page).toHaveURL(/sign-in/);
    // The board writes until it closes, so the tab forgets once more after that.
    await expect.poll(kept).not.toContain('Who has the key?');
  });
}
