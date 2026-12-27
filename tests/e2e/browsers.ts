import { existsSync, globSync } from 'node:fs';
import type { BrowserType } from '@playwright/test';

/**
 * Returns the configured browser, else the one made for this Playwright version, else the newest
 * one already on this machine. Nothing is ever downloaded.
 */
export function browserPath(browser: BrowserType, configured: string | undefined): string {
  const expected = configured ?? browser.executablePath();
  if (configured !== undefined || existsSync(expected)) return expected;
  const revision = /-(\d+)(?=[\\/])/;
  const newest = globSync(expected.replace(revision, '-*')).sort(
    (a, b) => Number(revision.exec(a)?.[1]) - Number(revision.exec(b)?.[1]),
  );
  return newest.at(-1) ?? expected;
}
