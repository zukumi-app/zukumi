import { expect } from '@playwright/test';
import { test } from '../coverage.ts';
import { cursor, openNote, placeCursor, report } from './writing.ts';

const SENTENCE = 'Bitte die Haftpflichtversicherungsbescheinigung bis Freitag abgeben';

test('with a sentence typed letter by letter should match the engine after every key', async ({
  page,
}) => {
  await openNote(page, '');
  await placeCursor(page, 0, 0);

  await page.keyboard.type(SENTENCE);

  const { text, updates, mismatches } = await report(page);
  expect(text).toEqual([SENTENCE]);
  expect(updates).toBeGreaterThanOrEqual(SENTENCE.length);
  expect(mismatches).toEqual([]);
});

test('with letters typed into a divided word should keep their order', async ({ page }) => {
  await openNote(page, SENTENCE);
  await placeCursor(page, 0, 'Bitte die Haftpflicht'.length);

  await page.keyboard.type('schutz');

  const { text, mismatches } = await report(page);
  expect(text).toEqual([SENTENCE.replace('pflicht', 'pflichtschutz')]);
  expect(mismatches).toEqual([]);
});

test('with Backspace at the start of a divided line should remove the letter before the hyphen', async ({
  page,
}) => {
  await openNote(page, SENTENCE);
  await placeCursor(page, 0, 'Bitte die Haftpflicht'.length);

  await page.keyboard.press('Backspace');

  const { text, mismatches } = await report(page);
  expect(text).toEqual([SENTENCE.replace('pflicht', 'pflich')]);
  expect(mismatches).toEqual([]);
});

test('with text typed after an emoji should match the engine after every key', async ({ page }) => {
  await openNote(page, 'Fertig 👍🏽');
  await placeCursor(page, 0, 'Fertig 👍🏽'.length);

  await page.keyboard.type('und bezahlt');

  const { text, mismatches } = await report(page);
  expect(text).toEqual(['Fertig 👍🏽und bezahlt']);
  expect(mismatches).toEqual([]);
});

test('with Enter within a line should match the engine in both paragraphs', async ({ page }) => {
  await openNote(page, 'Holz sortieren und stapeln');
  await placeCursor(page, 0, 'Holz sortieren '.length);

  await page.keyboard.press('Enter');
  await page.keyboard.type('dann ');

  const { text, mismatches } = await report(page);
  expect(text).toEqual(['Holz sortieren ', 'dann und stapeln']);
  expect(mismatches).toEqual([]);
});

test('with ArrowLeft across a divided word should pass every letter once', async ({ page }) => {
  await openNote(page, SENTENCE);
  await placeCursor(page, 0, 'Bitte die Haftpflichtver'.length);

  for (const offset of [23, 22, 21, 20, 19, 18]) {
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await cursor(page)).offset).toBe(offset);
  }
});

test('with ArrowUp should move the cursor to the line above', async ({ page }) => {
  await openNote(page, SENTENCE);
  await placeCursor(page, 0, 'Bitte die Haftpflichtversicher'.length);
  const before = await cursor(page);

  await page.keyboard.press('ArrowUp');

  await expect.poll(async () => before.top - (await cursor(page)).top).toBeCloseTo(26, 0);
});
