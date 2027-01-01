import { expect, type Locator, type Page } from '@playwright/test';
import { hasAll, isRecord } from '../../../scripts/json.ts';
import { objectsIn, type SavedObject } from '../answers.ts';
import { objectOn, showUnitsAsPixels, writeNotes, writingField } from '../board-page.ts';

/** Above the first note, so that nothing is in the way of the line. */
export const LEVEL = 150;

export const connector = (page: Page, texts: string): Locator =>
  objectOn(page, `Connector: ${texts}`);

async function placeEllipse(page: Page, x: number, text: string): Promise<void> {
  await page.keyboard.press('o');
  await page.mouse.move(x - 90, LEVEL - 60);
  await page.mouse.down();
  await page.mouse.move(x + 90, LEVEL + 60, { steps: 4 });
  await page.mouse.up();
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, `Ellipse: ${text}`)).toBeVisible();
}

/** Two ellipses on one level, 180 wide, with a selected connector from 290 to 750 between them. */
export async function connectEllipses(page: Page): Promise<void> {
  await writeNotes(page, 'One');
  await showUnitsAsPixels(page);
  await placeEllipse(page, 200, 'First');
  await placeEllipse(page, 840, 'Second');
  await page.keyboard.press('l');
  await page.mouse.move(200, LEVEL);
  await page.mouse.down();
  await page.mouse.move(840, LEVEL, { steps: 8 });
  await page.mouse.up();
  await expect(objectOn(page, /^Connector/)).toHaveCount(1);
}

/** Writes on the connector with a double click, and finishes with Escape. */
export async function writeAt(page: Page, x: number, text: string): Promise<void> {
  await page.mouse.dblclick(x, LEVEL);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
}

/** The same for whoever sees the board from somewhere else. */
export async function openTextAt(page: Page, share: number): Promise<void> {
  const line = objectOn(page, /^Connector/);
  await expect(line).toBeVisible();
  const box = await line.boundingBox();
  if (box === null) throw new Error('The connector is not visible');
  await page.mouse.dblclick(box.x + share * box.width, box.y + box.height / 2);
  await expect(writingField(page)).toBeFocused();
}

interface Texts {
  readonly direction: string;
  readonly fontSize: number;
  /** Share of the way and distance from the line, along the way. */
  readonly places: readonly (readonly [at: number, offset: number])[];
}

interface Place {
  readonly at: number;
  readonly offset: number;
}

/** The only connector as the server has saved it. */
async function savedConnector(page: Page, board: string): Promise<SavedObject | undefined> {
  const response = await page.request.get(`/api/boards/${board}/document`);
  const objects = await objectsIn(response);
  return objects.find(({ kind }) => kind === 'connector');
}

export async function routeOn(page: Page, board: string): Promise<unknown> {
  return (await savedConnector(page, board))?.props['route'];
}

/** The lines of the only added text, with everything that changes their look. */
export async function writtenOn(
  page: Page,
  board: string,
): Promise<readonly unknown[] | undefined> {
  const texts = Object.entries((await savedConnector(page, board))?.texts ?? {});
  return texts.find(([field]) => field.startsWith('caption/'))?.[1].content.content;
}

/** Where everything stands that is written on the only connector, and how. */
export async function textsOn(page: Page, board: string): Promise<Texts> {
  const props = (await savedConnector(page, board))?.props ?? {};
  const places = Object.entries(props)
    .filter(([name, value]) => name.startsWith('captions/') && value !== null)
    .flatMap(([, value]) =>
      hasAll<Place>(value, ['at', 'offset'])
        ? [[Math.round(value.at * 100) / 100, Math.round(value.offset)] as const]
        : [],
    )
    .sort(([a], [b]) => a - b);
  return { direction: String(props['textDirection']), fontSize: Number(props['fontSize']), places };
}

/** What the texts on the only connector have of their own, by what they say. */
export async function looksOn(page: Page, board: string): Promise<Record<string, object>> {
  const { props = {}, texts = {} } = (await savedConnector(page, board)) ?? {};
  return Object.fromEntries(
    Object.entries(texts).flatMap(([field, { content }]) => {
      const [run] = content.content.flatMap((line) => line.content ?? []);
      if (run === undefined) return [];
      const place = props[field === 'text' ? 'textPlace' : field.replace('caption/', 'captions/')];
      const { fontSize, textDirection } = isRecord(place) ? place : {};
      const color = run.marks?.find(({ type }) => type === 'color')?.attrs?.['color'];
      const look = {
        ...(color !== undefined && { color }),
        ...(fontSize !== undefined && { fontSize }),
        ...(textDirection !== undefined && { textDirection }),
      };
      return [[run.text, look]];
    }),
  );
}
