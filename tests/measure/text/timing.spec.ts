import { expect, test } from '@playwright/test';
import { openBench } from './compare.ts';

const WORDS = ['Werkzeug', 'Samstag', 'Nachbarschaftshilfe', 'sortieren', 'für', 'Akkuschrauber'];

test('with 3,000 different notes should lay them out within a second', async ({
  page,
}, testInfo) => {
  await openBench(page);
  const texts = Array.from({ length: 3000 }, (_, index) =>
    Array.from({ length: 6 }, (_word, place) => WORDS[(index * (place + 1)) % WORDS.length])
      .concat(String(index))
      .join(' '),
  );

  const duration = await page.evaluate((notes) => window.bench.timeLayouts(notes), texts);

  testInfo.annotations.push({ type: 'duration', description: `${duration.toFixed(0)} ms` });
  expect(duration).toBeLessThan(1000);
});
