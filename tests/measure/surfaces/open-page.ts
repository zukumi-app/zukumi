import type { Page } from '@playwright/test';
// Declares what the page offers to scripts.
import type {} from './page/main.ts';

export async function openBench(page: Page): Promise<void> {
  await page.goto('/tests/measure/surfaces/page/');
  await page.waitForFunction(() => 'surfaceBench' in window);
}
