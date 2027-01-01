import { expect } from '@playwright/test';
import {
  clickObject,
  drawFrame,
  objectOn,
  outOfReach,
  scrollTo,
  showBoard,
  tooSmall,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible, overflow, selectOption } from '../fixtures.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { voteBar, buttons, announced, startVote, openTogether } from '../support/votes.ts';

if (needsServer) {
  test('WRK-11 AK1: with a presentation after a vote should leave the room to the slides until it is over', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, host } = await openTogether(signIn, baseURL);
    await drawFrame(host, { x: 200, y: 420, title: 'Result' });
    await host.keyboard.press('Escape');
    await startVote(mira, baseURL, board);
    await voteBar(host).getByRole('button', { name: 'End vote' }).click();
    await expect(voteBar(host).getByRole('button', { name: 'Ranking' })).toBeVisible();
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();

    await host.getByRole('button', { name: 'Start presentation' }).click();

    const slides = host.getByRole('region', { name: 'Presentation' });
    await expect(slides.getByRole('status')).toHaveText('Slide 1 of 1: Result');
    await expect(voteBar(host)).toHaveCount(0);
    await slides.getByRole('button', { name: 'End presentation' }).click();
    await expect(voteBar(host).getByRole('button', { name: 'Ranking' })).toBeVisible();
  });

  test('BAR-04 AK2: with the own votes finished by keyboard should keep the focus on the button', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, host } = await openTogether(signIn, baseURL);
    await startVote(mira, baseURL, board);
    await voteBar(host).getByRole('button', { name: "I'm done" }).focus();

    await host.keyboard.press('Enter');

    const back = voteBar(host).getByRole('button', { name: 'Keep voting' });
    await expect(back).toBeEnabled();
    await expect(back).toBeFocused();
  });

  test('WRK-07 AK1: with only a question typed in should start with three votes for everyone', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL);
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await host.getByRole('button', { name: 'Start vote' }).click();
    await expect(host.getByRole('textbox', { name: 'Question' })).toBeFocused();
    await host.keyboard.type('What comes first?');

    await host.getByRole('button', { name: 'Start vote' }).click();

    await expect(voteBar(other).getByText('What comes first?')).toBeVisible();
    await expect(voteBar(other).getByText('3 of 3 votes left')).toBeVisible();
    await expect(announced(other, 'A vote has started: What comes first?')).toHaveCount(1);
  });

  test('WRK-07 AK1, AK9: with a new vote should suggest one vote per note, and warn once guests may vote', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await openTogether(signIn, baseURL);
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await host.getByRole('button', { name: 'Start vote' }).click();
    const guests = host.getByRole('switch', { name: 'Guests may vote' });
    const warning = host.getByText('Guests could vote more than once.');
    await expect(host.getByRole('combobox', { name: 'Votes per person' })).toHaveText('3');
    await expect(host.getByRole('combobox', { name: 'At most per note' })).toHaveText('1');
    await expect(guests).not.toBeChecked();
    await expect(warning).toHaveCount(0);

    await guests.click();

    await expect(guests).toBeChecked();
    await expect(warning).toBeVisible();
  });

  test('WRK-07 AK10: with an end in some days should tell everyone when the vote ends', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL);
    const end = new Date(Date.now() + 3 * 24 * 60 * 60_000);
    const day = end.toLocaleDateString('sv');
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await host.getByRole('button', { name: 'Start vote' }).click();
    await host.getByRole('textbox', { name: 'Question' }).fill('What comes first?');
    await selectOption(host, 'Duration', 'Until a date');

    await host.getByLabel('End', { exact: true }).fill(`${day}T17:30`);
    await host.getByRole('button', { name: 'Start vote' }).click();

    const weekday = end.toLocaleDateString('en-GB', { weekday: 'long' });
    await expect(voteBar(other)).toContainText(new RegExp(`Ends on ${weekday}.*17:30`));
    await expect(other.getByRole('timer')).toHaveCount(0);
  });

  test('WRK-07 AK3: with the vote open should show others only how many are done', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, host, other } = await openTogether(signIn, baseURL);
    await startVote(mira, baseURL, board, { perPerson: 1 });
    await expect(voteBar(host)).toBeVisible();
    await clickObject(host, 'Note, Straw: Soup');

    await host.keyboard.press('+');

    await expect(voteBar(other).getByText('1 of 2 people done')).toBeVisible({ timeout: 10_000 });
    await expect(objectOn(other, 'Note, Straw: Soup')).toBeVisible();
    await expect(objectOn(other, /vote/)).toHaveCount(0);
  });

  test('WRK-07 AK4: with the vote ended should show numbers and a ranking to everyone', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, host, other } = await openTogether(signIn, baseURL);
    await startVote(mira, baseURL, board);
    await expect(voteBar(host)).toBeVisible();
    await clickObject(host, 'Note, Straw: Soup');
    await host.keyboard.press('+');
    await expect(voteBar(host).getByText('2 of 3 votes left')).toBeVisible();
    await voteBar(host).getByRole('button', { name: 'End vote' }).click();
    await expect(objectOn(other, /^Note, Straw: Soup.*, 1 vote$/)).toBeVisible();

    await voteBar(other).getByRole('button', { name: 'Ranking' }).click();

    const ranking = other.getByRole('dialog', { name: 'Ranking' });
    await expect(ranking.getByRole('listitem')).toHaveText([/1\.\s*Soup\s*1 vote/]);
    await expect(ranking.getByText('1 person has voted.')).toBeVisible();
  });

  test('WRK-07 AK4: with an entry of the ranking clicked should lead to the note', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, host } = await openTogether(signIn, baseURL);
    await startVote(mira, baseURL, board);
    await expect(voteBar(host)).toBeVisible();
    await clickObject(host, /^Note, Straw: Soup/);
    await host.keyboard.press('+');
    await expect(voteBar(host).getByText('2 of 3 votes left')).toBeVisible();
    await clickObject(host, /^Note, Straw: Punch/);
    await voteBar(host).getByRole('button', { name: 'End vote' }).click();
    await voteBar(host).getByRole('button', { name: 'Ranking' }).click();
    const ranking = host.getByRole('dialog', { name: 'Ranking' });

    await ranking.getByRole('button', { name: /Soup/ }).click();

    await expect(ranking).toHaveCount(0);
    await expect(objectOn(host, /^Note, Straw: Soup/)).toHaveAttribute('aria-current', 'true');
    await expect(objectOn(host, /^Note, Straw: Punch/)).not.toHaveAttribute('aria-current');
    await expect(objectOn(host, /^Note, Straw: Soup/)).toBeInViewport({ ratio: 1 });
  });

  test('WRK-07 AK7: with "done" said early should count and be taken back', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, host } = await openTogether(signIn, baseURL);
    await startVote(mira, baseURL, board);
    await voteBar(host).getByRole('button', { name: "I'm done" }).click();
    await expect(voteBar(host).getByText('1 of 2 people done')).toBeVisible({ timeout: 10_000 });

    await voteBar(host).getByRole('button', { name: 'Keep voting' }).click();

    await expect(voteBar(host).getByText('0 of 2 people done')).toBeVisible({ timeout: 10_000 });
  });

  test('WRK-07 AK2: with the right to view only should show the question but no votes to give', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
    const board = await createBoard(mira, baseURL, 'Watch');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
    await startVote(mira, baseURL, board);
    const page = await emil.newPage();

    await page.goto(`/boards/${board}`);

    await expect(voteBar(page).getByText('What comes first?')).toBeVisible();
    await expect(voteBar(page).getByText(/votes left/)).toHaveCount(0);
    await expect(voteBar(page).getByRole('button')).toHaveCount(0);
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`BAR-08 AK1: with a phone in ${colorScheme} should start a vote without violation`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme });
      await page.goto(`/boards/${await createBoard(mira, baseURL, 'Phone')}`);
      await page.getByRole('button', { name: 'Workshop', exact: true }).click();
      await page.getByRole('button', { name: 'Start vote' }).click();
      await page.getByRole('combobox', { name: 'Votes per person' }).click();
      await page.getByRole('option', { name: '5', exact: true }).click();

      await page.getByRole('switch', { name: 'Guests may vote' }).click();

      await expect(page.getByText('Guests could vote more than once.')).toBeVisible();
      await expectAccessible(page);
      expect(await overflow(page)).toBe(0);
      expect(await tooSmall(page, 24)).toEqual([]);
    });
  }

  test('BAR-06 AK3: with 400 % zoom should start a vote, vote, end it and read the ranking', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    // What a page 1280 px wide has left when the browser enlarges it.
    await page.setViewportSize({ width: 320, height: 256 });
    await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
    await writeNotes(page, 'Soup');
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Start vote' }).click();
    await expect(page.getByRole('dialog')).toBeInViewport({ ratio: 1 });
    await page.getByRole('textbox', { name: 'Question' }).fill('What comes first?');
    await page.getByRole('button', { name: 'Start vote' }).click();
    await expect(voteBar(page)).toBeInViewport({ ratio: 1 });
    expect(await outOfReach(voteBar(page))).toEqual([]);
    const tools = page.getByRole('toolbar', { name: 'Tools' });
    await scrollTo(page, voteBar(page), tools);
    expect(await outOfReach(page.getByRole('toolbar', { name: 'View' }))).toEqual([]);
    await scrollTo(page, tools, voteBar(page), -400);
    expect(await overflow(page)).toBe(0);

    // The note is still selected.
    await buttons(page).getByRole('button', { name: 'Give a vote' }).click();
    await expect(voteBar(page).getByText('2 of 3 votes left')).toBeVisible();
    await voteBar(page).getByRole('button', { name: 'End vote' }).click();

    await expect(voteBar(page).getByRole('button', { name: 'End vote' })).toHaveCount(0);
    await expect(voteBar(page)).toBeInViewport({ ratio: 1 });
    expect(await outOfReach(voteBar(page))).toEqual([]);
    await voteBar(page).getByRole('button', { name: 'Ranking' }).click();
    const ranking = page.getByRole('dialog', { name: 'Ranking' });
    await expect(ranking).toBeInViewport({ ratio: 1 });
    await expect(ranking.getByRole('listitem')).toHaveText([/1\.\s*Soup\s*1 vote/]);
    await ranking.getByRole('button', { name: 'Close' }).click();
    await voteBar(page).getByRole('button', { name: 'Hide' }).click();
    await expect(voteBar(page)).toHaveCount(0);
  });
}
