import { expect, type Locator } from '@playwright/test';
import { signPaths } from '../../apps/web/app/teams/signs.ts';

/** Colour and sign are hidden from readers, because the name of the team stands next to them. */
export async function expectMark(
  place: Locator,
  color: string,
  sign: keyof typeof signPaths,
): Promise<void> {
  const mark = place.locator('.mark');
  await expect(mark).toBeVisible();
  await expect(mark).toHaveAttribute('style', new RegExp(`--zk-color-person-${color}\\b`));
  await expect(mark.locator('path')).toHaveAttribute('d', signPaths[sign]);
}
