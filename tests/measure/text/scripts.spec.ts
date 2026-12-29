import { expect } from '@playwright/test';
import { test } from '../coverage.ts';
import { BOARD_FONT, boardFont } from '../../../packages/engine/src/text/measure.ts';
import { cases } from './cases.ts';
import { comparePixels, LARGEST_OFFSET, openBench, show } from './compare.ts';

const FONT = boardFont(40);

test.beforeEach(async ({ page }) => {
  await openBench(page);
});

for (const [language, letters] of [
  ['Polish', 'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ'],
  ['Czech', 'áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ'],
  ['Turkish', 'çğıöşüÇĞİÖŞÜ'],
] as const) {
  test(`OBJ-01 AK5: with ${language} letters should find all of them in the board font`, async ({
    page,
  }) => {
    // Without the font of the system, which has all of these letters and would hide that one is missing.
    const font = `${String(BOARD_FONT.fontWeight)} 40px ${BOARD_FONT.fontFamily}`;
    // A letter that the font lacks is as wide as in the font that stands in for it. The last one is
    // Cyrillic and shows that this is noticed. Some browsers have one font for both generic names.
    const missing = await page.evaluate(
      ([family, text]) => {
        const context = document.createElement('canvas').getContext('2d');
        if (context === null) throw new Error('There is no canvas context.');
        const widthWith = (substitute: string, letter: string): number => {
          context.font = `${family}, ${substitute}`;
          return context.measureText(letter).width;
        };
        return Array.from(text).filter(
          (letter) =>
            widthWith('"Courier New", monospace', letter) !==
            widthWith('"Times New Roman", serif', letter),
        );
      },
      [font, `${letters}Ж`] as const,
    );

    expect(missing).toEqual(['Ж']);
  });
}

for (const [script, letters] of [
  ['Greek', 'αβγδλπω'],
  ['Cyrillic', 'бджлфщя'],
  ['Hebrew', 'אבגלמשת'],
  ['Arabic', 'بجدسعكم'],
  ['Japanese', 'あかさ水火木'],
] as const) {
  test(`OBJ-01 AK5: with ${script} letters should draw each of them differently`, async ({
    page,
  }) => {
    // Letters without any font would all be the same empty box.
    const pictures = await page.evaluate(
      ([font, text]) => {
        const canvas = document.createElement('canvas');
        canvas.width = 80;
        canvas.height = 80;
        // Kept in memory like the texts of the engine. Reading back from a busy graphics card may
        // yield an empty picture.
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (context === null) throw new Error('There is no canvas context.');
        context.font = font;
        return ['', ...Array.from(text)].map((letter) => {
          context.clearRect(0, 0, 80, 80);
          context.fillText(letter, 20, 55);
          return canvas.toDataURL();
        });
      },
      [FONT, letters] as const,
    );

    expect(new Set(pictures).size).toBe(Array.from(letters).length + 1);
  });
}

for (const name of ['Arabic', 'Hebrew', 'Arabic with Latin and digits']) {
  test(`OBJ-01 AK5: with "${name}" should read from right to left like the document`, async ({
    page,
  }) => {
    const textCase = cases.find((candidate) => candidate.name === name);
    if (textCase === undefined) throw new Error('There is no such case.');

    const { fieldLines, engineLines } = await show(page, textCase, 1);

    const { farthestX, farthestY } = await comparePixels(page);
    expect(engineLines).toEqual(fieldLines);
    expect(Math.max(farthestX, farthestY)).toBeLessThanOrEqual(LARGEST_OFFSET);
  });
}
