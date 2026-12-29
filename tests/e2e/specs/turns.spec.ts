import { expect, type BrowserContext, type Page } from '@playwright/test';
import { fixChance, openBoardPage, writeNotes } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test, type DemoKey } from '../real-server.ts';
import { needsServer } from '../stack.ts';

type SignIn = (person: DemoKey) => Promise<BrowserContext>;

const bar = (page: Page) => page.getByRole('region', { name: 'Order of turns' });
const plan = (page: Page) => page.getByRole('dialog', { name: 'Order of turns' });

/** Two people or more on a board, the first with the choices for the order of turns open. */
async function openPlan(
  signIn: SignIn,
  baseURL: string | undefined,
  ...more: DemoKey[]
): Promise<{ host: Page; other: Page }> {
  const [mira, aylin, ...others] = await Promise.all([
    signIn('mira'),
    signIn('aylin'),
    ...more.map((person) => signIn(person)),
  ]);
  const board = await createBoard(mira, baseURL, 'Turns', aylin, ...others);
  const host = await openBoardPage(mira, board);
  await writeNotes(host, 'One');
  const other = await openBoardPage(aylin, board);
  for (const context of others) await openBoardPage(context, board);
  const count = String(others.length + 2);
  await expect(host.getByRole('button', { name: `${count} people here, show all` })).toBeVisible();
  await host.getByRole('button', { name: 'Workshop', exact: true }).click();
  await host.getByRole('button', { name: 'Order of turns' }).click();
  await expect(plan(host).getByRole('list', { name: 'Order' }).getByRole('listitem')).toHaveCount(
    others.length + 2,
  );
  return { host, other };
}

/** Applies the order with the first person of the test at the top. */
async function beginWithMira(host: Page): Promise<void> {
  const up = plan(host).getByRole('button', { name: /^Move Mira .* up$/ });
  while (await up.isEnabled()) await up.click();
  await plan(host).getByRole('button', { name: 'Apply' }).click();
  await expect(bar(host).getByText('It is your turn')).toBeVisible();
}

if (needsServer) {
  test('WRK-10 AK2: with a plan not applied should show it to nobody else', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openPlan(signIn, baseURL);
    await expectAccessible(host);

    await plan(host).getByRole('button', { name: 'Shuffle again' }).click();

    await expect(bar(other)).toHaveCount(0);
  });

  test('WRK-10 AK2: with the order not saved should keep it for a second try', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openPlan(signIn, baseURL);
    const order = plan(host).getByRole('list', { name: 'Order' }).getByRole('listitem');
    const before = await order.allTextContents();
    const workshop = '**/api/boards/*/workshop';
    await host.route(workshop, (route) => route.abort());
    await plan(host).getByRole('button', { name: 'Apply' }).click();
    await expect(host.getByText(/no connection/i).first()).toBeVisible();
    await expect(order).toHaveText(before);
    await host.unroute(workshop);

    await plan(host).getByRole('button', { name: 'Apply' }).click();

    await expect(bar(other).getByText(/your turn|has the turn/)).toBeVisible();
    await expect(plan(host)).toHaveCount(0);
  });

  test('WRK-10 AK3: with the next person called should tell everybody whose turn it is', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openPlan(signIn, baseURL);
    await beginWithMira(host);
    await expect(bar(other).getByText('You are next')).toBeVisible();
    await expect(bar(other).getByRole('button')).toHaveCount(0);

    await bar(host).getByRole('button', { name: 'Next person' }).click();

    await expect(bar(other).getByText('It is your turn')).toBeVisible();
    await expectAccessible(other);
  });

  test('WRK-10 AK3: with the current person skipped should go on and give them the last turn', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openPlan(signIn, baseURL);
    await beginWithMira(host);

    await bar(host).getByRole('button', { name: 'Skip' }).click();

    await expect(bar(other).getByText('It is your turn')).toBeVisible();
    await expect(bar(other).getByText(/^Next: Mira/)).toBeVisible();
  });

  test('WRK-10 AK3: with the rest shuffled should name somebody else as the next one', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await openPlan(signIn, baseURL, 'jonas');
    await beginWithMira(host);
    const next = bar(host).getByText(/^Next: /);
    const before = await next.innerText();
    await fixChance(host, 0);

    await bar(host).getByRole('button', { name: 'Shuffle the rest' }).click();

    await expect(next).not.toHaveText(before);
    await expect(next).toBeVisible();
    await expect(bar(host).getByText('It is your turn')).toBeVisible();
  });

  test('WRK-10 AK1, AK3: with one person drawn should name them until it is ended', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openPlan(signIn, baseURL);
    await plan(host).getByRole('radio', { name: 'One person at random' }).click();
    await expect(plan(host).getByText(/^Chosen at random: /)).toBeVisible();
    await plan(host).getByRole('button', { name: 'Apply' }).click();
    await expect(bar(other).getByText(/your turn|has the turn/)).toBeVisible();

    await bar(host).getByRole('button', { name: 'End' }).click();

    await expect(bar(other)).toHaveCount(0);
  });
}
