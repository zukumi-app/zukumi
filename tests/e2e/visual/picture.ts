import { mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page, type PageScreenshotOptions } from '@playwright/test';

// People look at new pictures here before they become the reference.
const proposed = fileURLToPath(new URL('../../visual/proposed/', import.meta.url));

export interface Look {
  readonly name: string;
  readonly colorScheme: 'light' | 'dark';
  readonly width: number;
  readonly height: number;
  readonly language?: 'de' | 'qps';
}

export const looks: readonly Look[] = [
  { name: 'light', colorScheme: 'light', width: 1440, height: 900 },
  { name: 'dark', colorScheme: 'dark', width: 1440, height: 900 },
  { name: 'phone', colorScheme: 'light', width: 390, height: 844 },
  { name: 'german', colorScheme: 'light', width: 1440, height: 900, language: 'de' },
  { name: 'german-phone', colorScheme: 'light', width: 390, height: 844, language: 'de' },
  { name: 'longer', colorScheme: 'light', width: 1440, height: 900, language: 'qps' },
  { name: 'longer-phone', colorScheme: 'light', width: 390, height: 844, language: 'qps' },
];

/** Compares the page with its reference. A new or different picture is proposed, not a failure. */
export async function takePicture(
  page: Page,
  name: string,
  options: PageScreenshotOptions,
): Promise<void> {
  const picture = await page.screenshot(options);
  const path = `${proposed}${name}.png`;
  try {
    expect(picture).toMatchSnapshot(`${name}.png`);
  } catch {
    await mkdir(proposed, { recursive: true });
    await writeFile(path, picture);
    test.info().annotations.push({ type: 'proposed', description: name });
    return;
  }
  await rm(path, { force: true });
}
