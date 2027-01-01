import { expect, type Locator } from '@playwright/test';

/** Opens the colours of a bar. */
export async function openColors(bar: Locator): Promise<Locator> {
  await bar.getByRole('button', { name: /^(Text colour|Colour)$/ }).click();
  const colors = bar.page().getByRole('dialog');
  await expect(colors).toBeVisible();
  return colors;
}

/** A named colour is the only choice there, so the panel is gone afterwards. */
export async function chooseColor(bar: Locator, color: string): Promise<void> {
  const colors = await openColors(bar);
  await colors.getByRole('button', { name: color, exact: true }).click();
  await expect(colors).toHaveCount(0);
}
