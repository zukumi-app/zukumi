import { expect, type Page } from '@playwright/test';
import { test } from '../coverage.ts';
import type { Rect } from '../../../packages/model/src/index.ts';
import { sampleObject, testId } from '../../../packages/engine/dev/sample.ts';
import { openPlayground, quiet } from './playground.ts';

const note = (props: object) =>
  sampleObject(
    1,
    'note',
    { x: 0, y: 0, order: 'V00001', author: testId(901), assignee: testId(902), ...props },
    'Kasse',
  );

/** Shows one note with reactions and votes. */
async function open(page: Page, props: object, zoom: number): Promise<void> {
  await openPlayground(page);
  await page.evaluate(
    ({ object, scale }) => {
      const { engine, loadObjects } = window.playground;
      loadObjects([object]);
      engine.camera.jumpTo({ center: { x: 0, y: 0 }, zoom: scale });
      const at = { object: object.id, isStrong: false };
      engine.setBadges([
        { ...at, corner: 'left', text: '❤️ 2' },
        { ...at, corner: 'left', text: '💡 1' },
        { ...at, corner: 'right', text: '3' },
      ]);
    },
    { object: note(props), scale: zoom },
  );
  await quiet(page);
}

/** The plates in the order in which they were given. */
async function plates(page: Page): Promise<Rect[]> {
  const boxes = await Promise.all(
    ['❤️ 2', '💡 1', '3'].map((text) => page.getByText(text, { exact: true }).boundingBox()),
  );
  return boxes.flatMap((box) => box ?? []);
}

const looks = [
  ['a note', {}, 1],
  ['a small note', { scale: 0.7 }, 1],
  ['a small note from further away', { scale: 0.7 }, 0.72],
  ['a small wide note', { scale: 0.7, format: 'wide' }, 0.72],
] as const;

for (const [name, props, zoom] of looks) {
  test(`NOT-08 AK2: with reactions and votes at ${name} should cover none of them`, async ({
    page,
  }) => {
    await open(page, props, zoom);

    const shown = await plates(page);

    const overlaps = shown.flatMap((a, index) =>
      shown
        .slice(index + 1)
        .filter(
          (b) =>
            a.x < b.x + b.width &&
            b.x < a.x + a.width &&
            a.y < b.y + b.height &&
            b.y < a.y + a.height,
        ),
    );
    expect(shown).toHaveLength(3);
    expect(overlaps).toEqual([]);
  });
}

test('WRK-07 AK4: with votes and a reaction should put them at both lower corners', async ({
  page,
}) => {
  await open(page, {}, 1);

  const [first, , last] = await plates(page);

  // The upper left corner of the note is the middle of the page.
  const middle = (page.viewportSize()?.width ?? 0) / 2;
  expect(first?.x).toBeCloseTo(middle, 0);
  expect((last?.x ?? 0) + (last?.width ?? 0)).toBeCloseTo(middle + 200, 0);
});
