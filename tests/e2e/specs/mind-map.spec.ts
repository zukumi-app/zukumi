import { expect } from '@playwright/test';
import { objectOn, openBoardPage, settledCenterOf } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { insert, open } from '../support/contents.ts';
import { boxOf } from '../support/layout.ts';

test('OBJ-11, ZFL-11 AK3: with a mind map beside a note should not grow over it', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Room to grow');
  await insert(page, 'Mind map');
  await expect(page.getByRole('textbox', { name: /^Mind map topic/ })).toBeFocused();

  await page.keyboard.type('Garden and yard');
  await page.keyboard.press('Escape');

  const topic = objectOn(page, /^Mind map topic: Garden/);
  await settledCenterOf(topic);
  const [own, note] = await Promise.all([
    topic.boundingBox(),
    objectOn(page, /^Note, Straw: One/).boundingBox(),
  ]);
  if (own === null || note === null) throw new Error('Something is not visible');
  const isApart =
    own.x + own.width <= note.x ||
    note.x + note.width <= own.x ||
    own.y + own.height <= note.y ||
    note.y + note.height <= own.y;
  expect(isApart).toBe(true);
});

test('OBJ-11 AK3: with the plus on the left and the one of the new topic should grow there', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Topics'));
  await insert(page, 'Mind map');
  const field = page.getByRole('textbox', { name: /^Mind map topic/ });
  await expect(field).toBeFocused();
  await page.keyboard.type('Garden');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Add a subtopic on the right' })).toBeVisible();
  await expectAccessible(page, true);

  await page.getByRole('button', { name: 'Add a subtopic on the left' }).click();
  await expect(field).toBeFocused();
  await page.keyboard.type('Beds');
  await page.keyboard.press('Escape');
  // The bar has one of the same name, and the plus stands behind it.
  const more = page.getByRole('button', { name: 'Add a subtopic', exact: true });
  await expect(more).toHaveCount(2);
  await more.last().click();
  await expect(field).toBeFocused();
  await page.keyboard.type('Paths');
  await page.keyboard.press('Escape');

  const [garden, beds, paths] = await Promise.all(
    ['Garden', 'Beds', 'Paths'].map(async (name) => {
      const topic = objectOn(page, new RegExp(`^Mind map topic: ${name}`));
      await settledCenterOf(topic);
      return topic.boundingBox();
    }),
  );
  expect(beds?.x).toBeLessThan(garden?.x ?? 0);
  expect(paths?.x).toBeLessThan(beds?.x ?? 0);
});

test('OBJ-11 AK1: with Tab and Enter should let a mind map grow while writing', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Mind map');
  await insert(page, 'Mind map');

  await page.keyboard.type('Garden');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Beds');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Paths');
  await page.keyboard.press('Escape');

  const visibleBoxOf = async (name: RegExp) => {
    const topic = objectOn(page, name);
    await expect(topic).toBeVisible();
    return boxOf(topic);
  };
  const [garden, beds, paths] = await Promise.all([
    visibleBoxOf(/Garden/),
    visibleBoxOf(/Beds/),
    visibleBoxOf(/Paths/),
  ]);
  expect(beds.x).toBeGreaterThan(garden.x + garden.width);
  expect(paths.x).toBeCloseTo(beds.x, 0);
  expect(paths.y).toBeGreaterThan(beds.y);
});

test('OBJ-11 AK4: with arrows on a topic should go to the next one and say it', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Mind map');
  await insert(page, 'Mind map');
  await expect(page.getByRole('textbox', { name: /^Mind map topic/ })).toBeFocused();
  await page.keyboard.type('Garden');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Beds');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Paths');
  await page.keyboard.press('Escape');

  await page.keyboard.press('ArrowUp');

  const beds = objectOn(page, /Beds/);
  await expect(objectOn(page, /Paths/)).not.toHaveAttribute('aria-current');
  await expect(beds).toHaveAttribute('aria-current', 'true');
  // The list of objects has been put in order by now.
  await expect(beds).toBeFocused();
});

test('OBJ-11 AK4: with the first topic selected should lead to its topics by Tab and Space', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  // Tab follows the reading order, so nothing else may stand beside the map.
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Topics'));
  await insert(page, 'Mind map');
  await expect(page.getByRole('textbox', { name: /^Mind map topic/ })).toBeFocused();
  await page.keyboard.type('Garden');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Beds');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Paths');
  await page.keyboard.press('Escape');
  const [garden, beds, paths] = [/Garden/, /Beds/, /Paths/].map((name) => objectOn(page, name));
  if (garden === undefined || beds === undefined || paths === undefined)
    throw new Error('There are three topics.');
  await page.keyboard.press('ArrowLeft');
  await expect(garden).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(paths).toBeFocused();
  await page.keyboard.press('Space');
  await expect(garden).not.toHaveAttribute('aria-current');
  await expect(paths).toHaveAttribute('aria-current', 'true');

  await page.keyboard.press('ArrowUp');
  await expect(beds).toBeFocused();
});
