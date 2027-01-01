import { expect, type BrowserContext } from '@playwright/test';
import { textIn } from '../answers.ts';
import { address } from '../stack.ts';
import { patience, type Run } from './run.ts';

/** The link of a guest, made by the owner. */
async function linkTo(owner: BrowserContext, board: string): Promise<string> {
  const response = await owner.request.post(`/api/boards/${board}/links`, {
    data: { right: 'edit', expiresAt: new Date(Date.now() + 86_400_000).toISOString() },
    headers: { origin: address },
  });
  expect(response.status()).toBe(201);
  const token = await textIn(response, 'token');
  return `/join#${token}`;
}

async function signingWays(run: Run, round: number): Promise<void> {
  await run.openMenu('Mira Sandhoff');
  const isSwitched = await run.measure('Switch the person', round, {
    act: () => run.page.getByRole('button', { name: 'Aylin Torun' }).click(),
    done: () => run.overview('Aylin Torun'),
  });
  if (!isSwitched) {
    await run.startAgain();
    await run.signInAs('aylin');
    await run.overview('Aylin Torun');
  }
  await run.openMenu('Aylin Torun');
  const isOut = await run.measure('Sign out', round, {
    act: () => run.page.getByRole('button', { name: 'Sign out', exact: true }).click(),
    done: () =>
      run.page.getByRole('main').getByRole('button', { name: 'Mira Sandhoff' }).waitFor(patience),
  });
  if (!isOut) await run.startAgain();
  // Nobody else is signed in as this person, so nobody else is signed out.
  await run.signInAs('emil');
  await run.page.getByRole('button', { name: /settings and sign out/ }).click();
  const isOutEverywhere = await run.measure('Sign out everywhere', round, {
    act: () => run.page.getByRole('button', { name: 'Sign out everywhere' }).click(),
    done: () =>
      run.page.getByRole('main').getByRole('button', { name: 'Mira Sandhoff' }).waitFor(patience),
  });
  if (!isOutEverywhere) await run.startAgain();
}

async function guestWays(run: Run, round: number, guestBoard: string): Promise<void> {
  await run.page.goto(await linkTo(run.helper, guestBoard));
  await run.page.getByLabel('What is your name?').fill('Pia Lindgren');
  const isIn = await run.measure('Join as a guest', round, {
    act: () => run.page.keyboard.press('Enter'),
    done: run.boardIsThere,
  });
  if (!isIn) {
    await run.startAgain();
    return;
  }
  await run.page.getByRole('button', { name: 'Pia Lindgren (guest), settings' }).click();
  await run.page.getByRole('button', { name: 'Leave board' }).click();
  await run.page.getByText('You need the link').waitFor(patience);
  const isGone = await run.measure('Leave as a guest', round, {
    act: () => run.page.getByRole('button', { name: 'Leave board' }).click(),
    done: () =>
      run.page.getByRole('heading', { name: 'You have left the board' }).waitFor(patience),
  });
  if (!isGone) await run.startAgain();
}

/** Signing in and out, for people of the organization and for guests. */
export async function sessionWays(run: Run, round: number, guestBoard: string): Promise<void> {
  await signingWays(run, round);
  await guestWays(run, round, guestBoard);
}
