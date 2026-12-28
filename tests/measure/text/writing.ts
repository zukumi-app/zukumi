import type { Page } from '@playwright/test';
import type { TextCase } from './cases.ts';
import { openBench } from './compare.ts';
import type { Bench, TypingReport } from './page/main.ts';

export async function openNote(page: Page, ...paragraphs: string[]): Promise<void> {
  await openBench(page);
  const note: TextCase = { name: 'typing', box: 'note', language: 'de', paragraphs };
  await page.evaluate(async (shown) => {
    await window.bench.show(shown, 1);
    window.bench.only('field');
  }, note);
}

export function placeCursor(page: Page, paragraph: number, offset: number): Promise<void> {
  return page.evaluate(
    ([index, position]) => {
      window.bench.placeCursor(index, position);
    },
    [paragraph, offset] as const,
  );
}

export const report = (page: Page): Promise<TypingReport> =>
  page.evaluate(() => window.bench.typingReport());
export const cursor = (page: Page): Promise<ReturnType<Bench['cursor']>> =>
  page.evaluate(() => window.bench.cursor());
