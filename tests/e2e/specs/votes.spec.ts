import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  clickObject,
  drawFrame,
  objectOn,
  openBoardPage,
  outOfReach,
  scrollTo,
  showBoard,
  tooSmall,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible, overflow, selectOption } from '../fixtures.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

type SignIn = (person: 'mira' | 'aylin' | 'emil') => Promise<BrowserContext>;

const voteBar = (page: Page) => page.getByRole('region', { name: 'Vote', exact: true });
const buttons = (page: Page) => page.getByRole('toolbar', { name: 'Vote' });
const announced = (page: Page, text: string) =>
  page.locator('[aria-live]').filter({ hasText: text });

/** How much of the area each of the others shares with it, in square pixels. */
async function coveredBy(area: Locator, others: readonly Locator[]): Promise<number[]> {
  const [own, ...boxes] = await Promise.all([area, ...others].map((one) => one.boundingBox()));
  return boxes.map((box) => {
    if (own === undefined || own === null || box === null)
      throw new Error('All of them are on the page');
    const width = Math.min(own.x + own.width, box.x + box.width) - Math.max(own.x, box.x);
    const height = Math.min(own.y + own.height, box.y + box.height) - Math.max(own.y, box.y);
    return Math.max(0, width) * Math.max(0, height);
  });
}

/** Starts over HTTP, for tests about what follows. */
async function startVote(
  context: BrowserContext,
  baseURL: string | undefined,
  board: string,
  changes: object = {},
): Promise<void> {
  const response = await context.request.post(`/api/boards/${board}/votes`, {
    data: {
      question: 'What comes first?',
      perPerson: 3,
      perObject: 1,
      guestsMayVote: false,
      frame: null,
      durationMs: null,
      endsAt: null,
      ...changes,
    },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(201);
}

/** Two people on a board with two notes. */
async function openTogether(
  signIn: SignIn,
  baseURL: string | undefined,
): Promise<{ mira: BrowserContext; board: string; host: Page; other: Page }> {
  const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
  const board = await createBoard(mira, baseURL, 'Decide', aylin);
  const host = await openBoardPage(mira, board);
  await writeNotes(host, 'Soup', 'Punch');
  const other = await openBoardPage(aylin, board);
  await expect(objectOn(other, 'Note, Straw: Punch')).toBeVisible();
  return { mira, board, host, other };
}

if (needsServer) {
  test('WRK-11 AK1: with a presentation after a vote should leave the room to the slides until it is over', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, host } = await openTogether(signIn, baseURL);
    await drawFrame(host, 200, 420, 'Result');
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

  test('WRK-07 AK2: with a click should give a vote and take it back', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, host } = await openTogether(signIn, baseURL);
    await startVote(mira, baseURL, board);
    await expect(voteBar(host)).toBeVisible();
    await clickObject(host, 'Note, Straw: Soup');
    await buttons(host).getByRole('button', { name: 'Give a vote' }).click();
    await expect(objectOn(host, /^Note, Straw: Soup.*, 1 vote from you$/)).toBeVisible();
    await expect(voteBar(host).getByText('2 of 3 votes left')).toBeVisible();

    await buttons(host).getByRole('button', { name: 'Take a vote back' }).click();

    await expect(voteBar(host).getByText('3 of 3 votes left')).toBeVisible();
    await expect(objectOn(host, /^Note, Straw: Soup.*, 1 vote from you$/)).toHaveCount(0);
  });

  test('BAR-04 AK2: with the arrow keys should move within the votes at a note, which are one stop', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, other } = await openTogether(signIn, baseURL);
    await startVote(mira, baseURL, board);
    await clickObject(other, 'Note, Straw: Soup');
    const [take, give, more] = ['Take a vote back', 'Give a vote', 'More'].map((name) =>
      buttons(other).getByRole('button', { name }),
    ) as [Locator, Locator, Locator];
    await take.focus();

    await other.keyboard.press('ArrowRight');
    await expect(give).toBeFocused();
    await other.keyboard.press('End');
    await expect(more).toBeFocused();
    await other.keyboard.press('ArrowRight');
    await expect(take).toBeFocused();

    await expect(buttons(other).locator('[tabindex="0"]')).toHaveCount(1);
    await other.keyboard.press('Tab');
    await expect(buttons(other).locator(':focus')).toHaveCount(0);
  });

  test('WRK-07 AK2: with votes left should show only them at the note, until the person asks for more', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, host, other } = await openTogether(signIn, baseURL);
    const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selected objects' });
    await startVote(mira, baseURL, board);
    await expect(voteBar(other)).toBeVisible();
    await clickObject(other, 'Note, Straw: Soup');
    await expect(buttons(other)).toBeVisible();
    await expect(bar(other)).toHaveCount(0);
    await clickObject(host, 'Note, Straw: Soup');
    await expect(bar(host)).toBeVisible();

    await buttons(other).getByRole('button', { name: 'More' }).click();
    await expect(bar(other)).toBeVisible();
    await clickObject(other, 'Note, Straw: Punch');
    await expect(bar(other)).toHaveCount(0);

    await voteBar(other).getByRole('button', { name: "I'm done" }).click();
    await expect(bar(other)).toBeVisible();
  });

  test('WRK-07 AK2: with the own votes still on their way should keep every button where it will be', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, other } = await openTogether(signIn, baseURL);
    await other.setViewportSize({ width: 390, height: 844 });
    let answer = (): void => undefined;
    const isAllowed = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await other.route('**/votes/*/own', async (route) => {
      await isAllowed;
      await route.continue();
    });
    await startVote(mira, baseURL, board);
    await expect(voteBar(other)).toBeVisible();
    await expect(voteBar(other).getByText(/votes left/)).toBeHidden();
    const all = other.getByRole('button', { name: 'Show everything' });
    const before = [await voteBar(other).boundingBox(), await all.boundingBox()];

    answer();

    await expect(voteBar(other).getByText('3 of 3 votes left')).toBeVisible();
    await expect(voteBar(other).getByText('0 of 2 done')).toBeVisible();
    expect([await voteBar(other).boundingBox(), await all.boundingBox()]).toEqual(before);
  });

  test('WRK-07 AK2: with a phone should keep the votes clear of the bar for the note', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, other } = await openTogether(signIn, baseURL);
    await startVote(mira, baseURL, board);
    await other.setViewportSize({ width: 390, height: 844 });
    await expect(voteBar(other)).toBeVisible();
    // The notes lay beyond the edge of the smaller window.
    await other.getByRole('button', { name: 'Show everything' }).click();

    await clickObject(other, 'Note, Straw: Soup');

    await buttons(other).getByRole('button', { name: 'More' }).click();
    await expect(other.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    const votes = await buttons(other).boundingBox();
    const bar = await other.getByRole('toolbar', { name: 'Selected objects' }).boundingBox();
    if (votes === null || bar === null) throw new Error('Both bars belong to the selected note');
    const isClear = votes.y + votes.height <= bar.y || bar.y + bar.height <= votes.y;
    expect(isClear).toBe(true);
  });

  for (const who of ['host', 'other'] as const) {
    test(`WRK-07 AK2: with a phone held sideways should keep the votes clear of every bar for the ${who}`, async ({
      signIn,
      baseURL,
    }) => {
      const { mira, board, ...pages } = await openTogether(signIn, baseURL);
      const page = pages[who];
      await startVote(mira, baseURL, board);
      await page.setViewportSize({ width: 844, height: 390 });
      await expect(voteBar(page)).toBeVisible();
      await page.getByRole('button', { name: 'Show everything' }).click();

      await clickObject(page, 'Note, Straw: Soup');

      const more = buttons(page).getByRole('button', { name: 'More' });
      // Whoever leads the workshop has the whole bar right away.
      if (who === 'other') await more.click();
      const bars = [
        page.getByRole('toolbar', { name: 'Selected objects' }),
        page.getByRole('toolbar', { name: 'Tools' }),
        page.getByRole('toolbar', { name: 'View' }),
        voteBar(page),
      ];
      await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
      await expect.poll(() => coveredBy(buttons(page), bars)).toEqual([0, 0, 0, 0]);
    });
  }

  test('WRK-07 AK2, AK8: with plus and minus should vote for the note with the focus and say so', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, host } = await openTogether(signIn, baseURL);
    await startVote(mira, baseURL, board);
    // Until then nobody knows how many votes the person has.
    await expect(voteBar(host).getByText('3 of 3 votes left')).toBeVisible();
    await clickObject(host, 'Note, Straw: Soup');

    await host.keyboard.press('+');

    await expect(objectOn(host, /^Note, Straw: Soup.*, 1 vote from you$/)).toBeVisible();
    await expect(announced(host, 'Vote given, 2 of 3 left.')).toHaveCount(1);
    await host.keyboard.press('-');
    await expect(voteBar(host).getByText('3 of 3 votes left')).toBeVisible();
  });

  test('WRK-07 AK1: with more votes for a note than allowed should say why nothing happens', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, host } = await openTogether(signIn, baseURL);
    await startVote(mira, baseURL, board);
    await expect(voteBar(host).getByText('3 of 3 votes left')).toBeVisible();
    await clickObject(host, 'Note, Straw: Soup');
    await host.keyboard.press('+');

    await host.keyboard.press('+');

    await expect(host.getByText('You cannot give this note any more votes.')).toBeVisible();
    await expect(voteBar(host).getByText('2 of 3 votes left')).toBeVisible();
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

    await expect(voteBar(other).getByText('1 of 2 done')).toBeVisible({ timeout: 10_000 });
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
    await expect(voteBar(host).getByText('1 of 2 done')).toBeVisible({ timeout: 10_000 });

    await voteBar(host).getByRole('button', { name: 'Keep voting' }).click();

    await expect(voteBar(host).getByText('0 of 2 done')).toBeVisible({ timeout: 10_000 });
  });

  test('WRK-07 AK2: with the right to view only should show the question but no votes to give', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
    const board = await createBoard(mira, baseURL, 'Watch');
    await giveRight(mira, baseURL, board, await idOf(emil), 'view');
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
