import { expect } from '@playwright/test';
import { test } from '../coverage.ts';
import { openNote, placeCursor, report } from './writing.ts';

const BEFORE = 'Bitte Haftpflicht';
const COMPOSED = 'versicherung';

test('with an input method composing should keep the lines', async ({ page }) => {
  await openNote(page, BEFORE);
  await placeCursor(page, 0, BEFORE.length);
  const input = await page.context().newCDPSession(page);
  const caret = { selectionStart: COMPOSED.length, selectionEnd: COMPOSED.length };

  await input.send('Input.imeSetComposition', { text: COMPOSED, ...caret });

  const lines = await page.evaluate(() => window.bench.fieldLines());
  expect(lines).toEqual(['Bitte', BEFORE.slice(6) + COMPOSED]);
});

test('with an input method done should match the engine again', async ({ page }) => {
  await openNote(page, BEFORE);
  await placeCursor(page, 0, BEFORE.length);
  const input = await page.context().newCDPSession(page);
  await input.send('Input.imeSetComposition', { text: 'ver', selectionStart: 3, selectionEnd: 3 });

  await input.send('Input.insertText', { text: COMPOSED });

  await expect
    .poll(() => page.evaluate(() => window.bench.fieldLines()))
    .toEqual(['Bitte', 'Haftpflicht-', COMPOSED]);
  const { text, mismatches } = await report(page);
  expect(text).toEqual([BEFORE + COMPOSED]);
  expect(mismatches).toEqual([]);
});
