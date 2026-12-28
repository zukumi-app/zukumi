import { expect } from '@playwright/test';
import { test } from '../coverage.ts';
import { drag, middleOf, openPlayground, propsOf, quiet, state } from './playground.ts';
import { loseGraphics, openLongNote, belowLongNote } from './board-parts.ts';

test('ZFL-15 AK1: with the graphics context lost during a drag should still save the drag', async ({
  page,
}) => {
  await openPlayground(page);
  const from = await middleOf(page, 9);
  const before = await propsOf(page, 9);
  await drag(page, from, { x: from.x + 60, y: from.y });

  await loseGraphics(page);
  await expect.poll(async () => (await state(page))?.graphics).toBe('restoring');
  await page.mouse.move(from.x + 120, from.y + 40);
  await page.mouse.up();

  expect(await propsOf(page, 9)).toEqual({ x: before.x + 120, y: before.y + 40 });
});

test('ZFL-15 AK1: with the graphics context lost while writing should keep every character', async ({
  page,
}) => {
  await openPlayground(page, 'count=1');
  const { x, y } = await middleOf(page, 0);
  await page.mouse.dblclick(x, y);
  await expect(page.locator('#writer')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');

  await page.keyboard.type('Vor');
  await loseGraphics(page);
  await page.keyboard.type(' und nach');

  const text = await page.evaluate(() => {
    const { document, ids } = window.playground;
    const { content = [] } = document().get(ids()[0] ?? '')?.texts['text']?.content ?? {};
    return content
      .flatMap((paragraph) => (paragraph.content ?? []).map((run) => run.text))
      .join('');
  });
  expect(text).toBe('Vor und nach');
});

test('ZFL-15 AK1: with the graphics context lost should show the same picture within 2 s', async ({
  page,
}) => {
  // One note without emoji, which WebKit does not draw the same way twice.
  await openPlayground(page, 'count=1&bare');
  const before = await page.screenshot();

  await loseGraphics(page);
  await expect.poll(async () => (await state(page))?.graphics).toBe('restoring');

  await expect
    .poll(async () => (await state(page))?.graphics, { timeout: 2000, intervals: [100] })
    .toBe('ok');
  await quiet(page);
  expect(before.equals(await page.screenshot())).toBe(true);
});

test('NOT-04 AK6: with the focus on a cut text should show all of it', async ({ page }) => {
  await openLongNote(page);
  const cut = await page.screenshot({ clip: belowLongNote });

  await page.evaluate(() => {
    window.playground.engine.run({ type: 'focus_next' });
  });
  await quiet(page);

  expect(cut.equals(await page.screenshot({ clip: belowLongNote }))).toBe(false);
});

test('NOT-04 AK6: with the pointer on a cut text should show all of it', async ({ page }) => {
  await openLongNote(page);
  const below = belowLongNote;
  const cut = await page.screenshot({ clip: below });

  await page.mouse.move(400, 200);
  await quiet(page);
  const whole = await page.screenshot({ clip: below });
  await page.mouse.move(1100, 700);
  await quiet(page);

  expect(cut.equals(whole)).toBe(false);
  expect(cut.equals(await page.screenshot({ clip: below }))).toBe(true);
});

for (const { face, files, marks } of [
  { face: 'font', files: '**/*.woff2', marks: [] },
  { face: 'italic font', files: '**/*italic*.woff2', marks: [{ type: 'italic' as const }] },
]) {
  test(`with the ${face} out of reach should still draw the text`, async ({ page }) => {
    await page.route(files, (route) => route.abort());
    await openPlayground(page, 'count=1&bare');
    const { x, y } = await middleOf(page, 0);
    const clip = { x: x - 80, y: y - 80, width: 160, height: 160 };
    const write = async (runs: { type: 'text'; text: string; marks: typeof marks }[]) => {
      await page.evaluate((content) => {
        const { document, engine, ids } = window.playground;
        const [id = ''] = ids();
        document().write(id, 'text', { type: 'doc', content: [{ type: 'paragraph', content }] });
        engine.invalidate(new Set([id]));
      }, runs);
      await quiet(page);
    };
    await write([]);
    const empty = await page.screenshot({ clip });

    await write([{ type: 'text', text: 'Leiter', marks }]);

    expect(empty.equals(await page.screenshot({ clip }))).toBe(false);
  });
}
