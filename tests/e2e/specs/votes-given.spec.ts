import { expect, type Locator, type Page } from '@playwright/test';
import { centerOf, clickObject, objectOn, settledCenterOf } from '../board-page.ts';
import { test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { phoneView, showEverything } from '../support/narrow.ts';
import {
  voteBar,
  buttons,
  announced,
  coveredBy,
  startVote,
  openTogether,
} from '../support/votes.ts';

if (needsServer) {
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

  test('WRK-07 AK2: with a vote that does not arrive should say so and not count it', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, host } = await openTogether(signIn, baseURL);
    await startVote(mira, baseURL, board);
    await expect(voteBar(host).getByText('3 of 3 votes left')).toBeVisible();
    await clickObject(host, 'Note, Straw: Soup');
    await host.route('**/votes/**', (route) => route.abort());

    await buttons(host).getByRole('button', { name: 'Give a vote' }).click();

    await expect(host.getByText(/no connection/i).first()).toBeVisible();
    await expect(voteBar(host).getByText('3 of 3 votes left')).toBeVisible();
    await expect(objectOn(host, /1 vote from you$/)).toHaveCount(0);
  });

  test('WRK-07 AK1: with the menu closed before the vote starts should keep the question', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await openTogether(signIn, baseURL);
    const question = host.getByRole('textbox', { name: 'Question' });
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await host.getByRole('button', { name: 'Start vote' }).click();
    await question.fill('What comes first?');
    await host.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();

    await host.getByRole('button', { name: 'Start vote' }).click();

    await expect(question).toHaveValue('What comes first?');
  });

  test('BAR-04 AK2: with the arrow keys should move within the votes at a note, which are one stop', async ({
    signIn,
    baseURL,
  }) => {
    const { mira, board, other } = await openTogether(signIn, baseURL);
    await startVote(mira, baseURL, board);
    await clickObject(other, 'Note, Straw: Soup');
    const named = (name: string): Locator => buttons(other).getByRole('button', { name });
    const [take, give, more] = [named('Take a vote back'), named('Give a vote'), named('More')];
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
    const view = phoneView(other);
    const before = [await voteBar(other).boundingBox(), await view.boundingBox()];

    answer();

    await expect(voteBar(other).getByText('3 of 3 votes left')).toBeVisible();
    await expect(voteBar(other).getByText('0 of 2 people done')).toBeVisible();
    expect([await voteBar(other).boundingBox(), await view.boundingBox()]).toEqual(before);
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
    await showEverything(other);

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
      const soup = objectOn(page, 'Note, Straw: Soup');
      const before = await settledCenterOf(soup);
      await page.getByRole('button', { name: 'Show everything' }).click();
      // Its element stays at the former place until the view has stopped.
      await expect.poll(() => centerOf(soup)).not.toEqual(before);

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

    const plus = buttons(host).getByRole('button', { name: 'Give a vote' });
    await expect(plus).toHaveAttribute('aria-disabled', 'true');
    await expect(plus).toHaveAccessibleDescription('You cannot give this note any more votes.');

    await host.keyboard.press('+');

    await expect(announced(host, 'You cannot give this note any more votes.')).toHaveCount(1);
    await plus.click({ force: true });
    await expect(host.getByRole('tooltip')).toHaveText('You cannot give this note any more votes.');
    await expect(voteBar(host).getByText('2 of 3 votes left')).toBeVisible();
  });
}
