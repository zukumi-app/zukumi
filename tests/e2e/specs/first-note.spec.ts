import { expect } from '@playwright/test';
import { holdCodeBack } from '../first-field.ts';
import { firstNote, hold } from '../first-sentence.ts';
import { speak } from '../language.ts';
import { expectAccessible, test } from '../fixtures.ts';
import { board, problem } from '../mock-api.ts';

const kept = 'Your text stays in this note.';

test('BRD-02 AK1: with a failure should keep the text and try the same board again', async ({
  quietPage,
  api,
}) => {
  api.boards();
  api.on('POST /api/boards', () => problem(503, 'unavailable'));
  await quietPage.goto('/');
  await expect(firstNote(quietPage)).toBeFocused();
  await quietPage.keyboard.type('Bring ladders');
  await expect(quietPage.getByRole('alert')).toContainText(kept);
  await expectAccessible(quietPage);

  await quietPage.getByRole('button', { name: 'Try again' }).click();

  const attempts = () => api.requests.filter(({ method }) => method === 'POST');
  await expect.poll(() => attempts().length).toBe(2);
  await expect(firstNote(quietPage)).toHaveValue('Bring ladders');
  await expect(firstNote(quietPage)).toBeFocused();
});

test('Q-08: with a reload after a failure should still have the text', async ({
  quietPage,
  api,
}) => {
  api.boards();
  api.on('POST /api/boards', () => problem(503, 'unavailable'));
  await quietPage.goto('/');
  await expect(firstNote(quietPage)).toBeFocused();
  await quietPage.keyboard.type('Bring ladders');
  await expect(quietPage.getByRole('alert')).toBeVisible();
  // Firefox reports every file whose loading ends with the page.
  await quietPage.waitForLoadState('networkidle');

  await quietPage.reload();

  await expect(firstNote(quietPage)).toHaveValue('Bring ladders');
});

test('BRD-03 AK1: with the first character should take away the way to the templates but not its room', async ({
  quietPage,
  api,
}) => {
  api.boards();
  api.on('POST /api/boards', () => problem(503, 'unavailable'));
  await quietPage.goto('/');
  const templates = quietPage
    .getByRole('main')
    .getByRole('button', { name: 'Start from a template' });
  await expect(templates).toBeVisible();
  const before = await firstNote(quietPage).boundingBox();

  await quietPage.keyboard.type('B');

  await expect(templates).toBeHidden();
  expect(await firstNote(quietPage).boundingBox()).toMatchObject({
    x: before?.x,
    width: before?.width,
  });
});

test('BRD-03 AK1: with larger text and a question in two lines should leave the line of the caret free', async ({
  quietPage,
  api,
}) => {
  api.boards();
  await quietPage.goto('/');
  await expect(firstNote(quietPage)).toBeFocused();

  await quietPage.evaluate(() => {
    document.documentElement.classList.add('larger-text');
  });
  await speak(quietPage, 'de');

  const field = quietPage.getByRole('textbox', { name: 'Was beschäftigt Sie?' });
  await expect(field).toBeFocused();
  const caret = await field.evaluate((element: HTMLTextAreaElement) => {
    const { top, width } = element.getBoundingClientRect();
    const scale = width / element.offsetWidth;
    return top + Number.parseFloat(getComputedStyle(element).paddingTop) * scale;
  });
  const question = await quietPage
    .getByText('Was beschäftigt Sie?', { exact: true })
    .evaluate((paper) => {
      const words = document.createRange();
      words.selectNodeContents(paper);
      return words.getBoundingClientRect().bottom;
    });
  expect(question).toBeLessThanOrEqual(caret);
});

test('BRD-03 AK1: should write in a font that phones do not enlarge, at the size of the board', async ({
  quietPage,
  api,
}) => {
  api.boards();
  await quietPage.goto('/');

  const { font, shown } = await firstNote(quietPage).evaluate((field: HTMLTextAreaElement) => {
    const size = Number.parseFloat(getComputedStyle(field).fontSize);
    return { font: size, shown: (size * field.getBoundingClientRect().width) / field.offsetWidth };
  });

  expect(font).toBeGreaterThanOrEqual(16);
  expect(shown).toBeCloseTo(15.6, 1);
});

test('with the Tab key should reach what is around the note in the order of the page', async ({
  quietPage,
  api,
}) => {
  api.boards();
  await quietPage.goto('/');
  await expect(firstNote(quietPage)).toBeFocused();

  await quietPage.keyboard.press('Tab');

  await expect(quietPage.getByRole('button', { name: 'Start from a template' })).toBeFocused();
  await quietPage.keyboard.press('Shift+Tab');
  await expect(firstNote(quietPage)).toBeFocused();
});

test('with the Tab key past the end of the page should begin anew at its top', async ({
  quietPage,
  api,
}) => {
  api.boards();
  await quietPage.goto('/');
  await expect(firstNote(quietPage)).toBeFocused();
  const isAtNote = () => firstNote(quietPage).evaluate((note) => note === document.activeElement);
  const top = quietPage.getByRole('banner').locator(':focus');

  let stops = 0;
  do {
    await quietPage.keyboard.press('Tab');
    stops += 1;
  } while (stops < 40 && (await top.count()) === 0 && !(await isAtNote()));

  await expect(top).toHaveCount(1);
});

test('Q-08: with somebody typing before the list is there should write all of it', async ({
  quietPage,
  api,
}) => {
  api.boards();
  const release = await hold(quietPage, /\/api\/boards\?/);
  api.on('POST /api/boards', () => problem(503, 'unavailable'));
  await quietPage.goto('/');
  await expect(quietPage.getByRole('heading', { level: 1 })).toBeVisible();
  await quietPage.keyboard.type('Bring ladders');

  release();

  await expect(firstNote(quietPage)).toHaveValue('Bring ladders');
});

test('Q-08: with the tooltips arriving last should not keep anybody from writing', async ({
  quietPage,
  api,
}) => {
  api.boards();
  api.on('POST /api/boards', () => problem(503, 'unavailable'));
  const tooltips = await holdCodeBack(quietPage.context(), 'tip floating');
  await quietPage.goto('/');
  await tooltips.isWanted;

  await expect(firstNote(quietPage)).toBeFocused();
  await quietPage.keyboard.type('Bring ');
  tooltips.release();
  await quietPage.keyboard.type('ladders');

  await expect(firstNote(quietPage)).toHaveValue('Bring ladders');
  await quietPage.context().unrouteAll({ behavior: 'ignoreErrors' });
});

test('BRD-02: with boards should not take the focus or offer the note', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));

  await quietPage.goto('/');

  await expect(quietPage.getByRole('link', { name: 'Board 1' })).toBeVisible();
  await expect(firstNote(quietPage)).toHaveCount(0);
  await expect(quietPage.getByRole('button', { name: 'New board' })).toBeVisible();
});
