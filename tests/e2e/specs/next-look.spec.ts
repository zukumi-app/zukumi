import { expect, type Page } from '@playwright/test';
import { showBoard } from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { bar } from '../support/contents.ts';
import { tools } from '../support/layout.ts';

/** Which tools draw a contour around the colour of the next object. */
const contours = (page: Page): Promise<Record<string, boolean>> =>
  tools(page).evaluate((area) => {
    const has = (tool: string, drawn: string) => {
      const icon = area.querySelector(`[data-tool=${tool}] ${drawn}`);
      if (icon === null) throw new Error(`The tool ${tool} is missing`);
      const { filter, outlineStyle } = getComputedStyle(icon);
      return filter !== 'none' || outlineStyle !== 'none';
    };
    return { note: has('note', '.paper'), text: has('text', 'svg'), shape: has('shape', 'svg') };
  });

/** Which colours of a white shape have a contour on the buttons of its bar. */
const contoursInBar = (page: Page): Promise<Record<string, boolean>> =>
  bar(page).evaluate((area) => {
    const has = (drawn: string) => {
      const mark = area.querySelector(drawn);
      if (mark === null) throw new Error(`There is no ${drawn}`);
      return getComputedStyle(mark).filter !== 'none';
    };
    return { line: has('.mark.line'), text: has('.strip') };
  });

async function addShape(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Shape', exact: true }).click();
  await page
    .getByRole('group', { name: 'All shapes' })
    .getByRole('button', { name: 'Rectangle', exact: true })
    .click();
  await page.mouse.click(700, 400);
  await page.keyboard.press('Escape');
  await expect(bar(page)).toBeVisible();
}

if (needsServer) {
  test('ZFL-10 AK6: with white used last should keep the tools visible in every scheme', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const white = '#ffffff';
    await ownPreferences(page, {
      colorScheme: 'system',
      toolDefaults: {
        note: { color: white },
        text: { color: white },
        shape: { fill: white, stroke: 'none' },
      },
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await showBoard(page, await createBoard(mira, baseURL, 'Colours'));

    await expect.poll(() => contours(page)).toEqual({ note: true, text: true, shape: true });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => contours(page)).toEqual({ note: false, text: false, shape: false });
    await page.emulateMedia({ forcedColors: 'active' });
    await expect.poll(() => contours(page)).toEqual({ note: true, text: true, shape: true });
  });

  test('ZFL-10 AK6: with a white line and white text should keep their buttons in the bar visible', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const white = '#ffffff';
    await ownPreferences(page, {
      colorScheme: 'system',
      toolDefaults: { shape: { fill: white, stroke: white, textColor: white } },
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await showBoard(page, await createBoard(mira, baseURL, 'Colours'));
    await addShape(page);

    await expect.poll(() => contoursInBar(page)).toEqual({ line: true, text: true });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => contoursInBar(page)).toEqual({ line: false, text: false });
    await page.emulateMedia({ forcedColors: 'active' });
    await expect.poll(() => contoursInBar(page)).toEqual({ line: true, text: true });
  });
}
