import { expect, type BrowserContext, type Page } from '@playwright/test';
import type * as inkModule from '../../measure/text/page/ink.ts';
import { objectOn, openBoardPage, showBoard, writingField } from '../board-page.ts';
import { bundleModule } from '../bundle.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

declare const tested: typeof inkModule;

interface Line {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Difference {
  /** Farthest distance of a line in CSS pixels. */
  shift: number;
  /** Farthest deviation in the amount of ink. Other words in a line change it a lot. */
  ink: number;
}

const largestShift = 0.5;
const largestInkDeviation = 0.1;

/** Where the browser shows the lines of the field. */
async function linesOf(page: Page): Promise<Line[]> {
  return writingField(page).evaluate((field) => {
    const range = document.createRange();
    range.selectNodeContents(field);
    const lines: Line[] = [];
    const rects = [...range.getClientRects()].filter(({ width }) => width > 1);
    for (const { left, top, right, bottom } of rects) {
      const line = lines.find(
        (known) => top < (known.top + known.bottom) / 2 && bottom > known.top,
      );
      if (line === undefined) lines.push({ left, top, right, bottom });
      else {
        line.left = Math.min(line.left, left);
        line.right = Math.max(line.right, right);
      }
    }
    return lines;
  });
}

/** An empty page that offers the comparison. The content policy of the app does not apply to it. */
async function openComparison(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  const script = await bundleModule('../../tests/measure/text/page/ink.ts');
  await page.addScriptTag({ content: `${script};globalThis.tested = tested;` });
  return page;
}

async function pictureOf(page: Page): Promise<string> {
  return (await page.screenshot({ scale: 'device' })).toString('base64');
}

function compare(
  page: Page,
  {
    written,
    drawn,
    lines,
    ratio,
  }: {
    readonly written: string;
    readonly drawn: string;
    readonly lines: Line[];
    readonly ratio: number;
  },
): Promise<Difference> {
  return page.evaluate(
    async ([before, after, areas, scale]) => {
      const [first, second] = [await tested.readInk(before), await tested.readInk(after)];
      const differences = areas.map(({ left, top, right, bottom }) => {
        const area = {
          left: left * scale - 6,
          right: right * scale + 6,
          top: top * scale,
          bottom: bottom * scale,
        };
        const [x, y] = (['x', 'y'] as const).map((axis) =>
          Math.abs(tested.shiftBetween(first, second, { area, axis, reach: 4 })),
        );
        const ink = tested.inkWithin(second, area) / tested.inkWithin(first, area);
        return { shift: Math.max(x ?? 0, y ?? 0) / scale, ink: Math.abs(ink - 1) };
      });
      return {
        shift: Math.max(...differences.map(({ shift }) => shift)),
        ink: Math.max(...differences.map(({ ink }) => ink)),
      };
    },
    [written, drawn, lines, ratio] as const,
  );
}

/** Leaves the field and compares where the canvas draws the same lines. */
async function expectNothingMoves(page: Page, comparison: Page): Promise<void> {
  const lines = await linesOf(page);
  const ratio = await page.evaluate(() => window.devicePixelRatio);
  const written = await pictureOf(page);

  await writingField(page).press('Escape');

  await expect(objectOn(page, /^Note, Straw/)).toBeVisible();
  expect(lines.length).toBeGreaterThan(1);
  // The canvas draws the text sharply a moment after the field has gone.
  await expect(async () => {
    const drawn = await pictureOf(page);
    const { shift, ink } = await compare(comparison, { written, drawn, lines, ratio });
    expect(shift).toBeLessThanOrEqual(largestShift);
    expect(ink).toBeLessThanOrEqual(largestInkDeviation);
  }).toPass({ timeout: 5_000 });
}

if (needsServer) {
  for (const { name, text, steps } of [
    { name: 'a long word', text: 'Bring the Haftpflichtversicherungsbescheinigung', steps: 0 },
    { name: 'an enlarged view', text: 'Lend ladders at the weekend', steps: 1 },
    { name: 'Arabic beside English', text: 'مرحبا Mira, نلتقي في (Room 14) يوم 3.5', steps: 0 },
    { name: 'English beside Arabic', text: 'Bring غراء الخشب (2 kg) to مريم at 14:30', steps: 1 },
    { name: 'emoji', text: 'Saw 🪚 back ✅ at two 🎉', steps: 1 },
  ]) {
    test(`OBJ-01 AK1: with ${name} should not move any text when writing ends`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Text'));
      const comparison = await openComparison(mira);
      await page.bringToFront();
      await expect(writingField(page)).toBeFocused();
      await page.keyboard.insertText(text);
      await expect(writingField(page)).toHaveText(text);
      for (let step = 0; step < steps; step += 1) {
        await page.getByRole('button', { name: 'Zoom in' }).click();
      }

      await expectNothingMoves(page, comparison);
    });
  }

  for (const { name, size } of [
    { name: 'larger', size: '96' },
    { name: 'smaller', size: '14' },
  ]) {
    test(`with some ${name} words should not move any text when writing ends`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { level: 'advanced' });
      await showBoard(page, await createBoard(mira, baseURL, 'Text'));
      const comparison = await openComparison(mira);
      await page.bringToFront();
      await expect(writingField(page)).toBeFocused();
      await page.keyboard.insertText('Lend ladders at the weekend');
      await page.keyboard.press('ControlOrMeta+Shift+ArrowLeft');
      const button = page.getByRole('button', { name: /^Text size/ });
      const before = (await button.getAttribute('aria-label')) ?? '';
      await button.click();
      await page.getByRole('textbox', { name: 'Own size' }).fill(size);
      await page.keyboard.press('Enter');
      // The note fits its text anew, so the words get another size than the one typed.
      await expect(button).not.toHaveAccessibleName(before);
      await page.keyboard.press('ArrowRight');

      await expectNothingMoves(page, comparison);
    });
  }
}
