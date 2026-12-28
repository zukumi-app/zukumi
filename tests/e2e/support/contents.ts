import type { Locator, Page } from '@playwright/test';
import { openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, type DemoKey } from '../real-server.ts';

export const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });

export async function insert(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

type SignIn = (
  person: DemoKey,
) => ReturnType<Page['context']> | Promise<ReturnType<Page['context']>>;

export async function open(
  signIn: SignIn,
  baseURL: string | undefined,
  name: string,
): Promise<Page> {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, name));
  await writeNotes(page, 'One');
  return page;
}
