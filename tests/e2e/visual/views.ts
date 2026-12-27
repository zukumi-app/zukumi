import { expect, type Page } from '@playwright/test';
import { speak } from '../language.ts';
import { accessList, board, personalPlace, persons, type MockApi } from '../mock-api.ts';
import type { Look } from './picture.ts';

const noon = new Date('2026-12-23T12:00:00');

const names = [
  'Winter party in the yard',
  'Tool wall',
  'Lending process, from the first question to the return',
  'First visit',
  'Quarterly plan',
];

function visited(number: number, name: string): Record<string, unknown> {
  return board(number, {
    name,
    place: personalPlace(number === 3 ? persons.jonas : persons.mira),
    visitedAt: new Date(noon.getTime() - number * 5_400_000).toISOString(),
    present: number === 0 ? [persons.jonas, persons.aylin] : [],
  });
}

const few = names.map((name, index) => visited(index, name));
const many = Array.from({ length: 200 }, (_, index) =>
  visited(index, `${names[index % names.length] ?? ''} ${String(index + 1)}`),
);

interface View {
  readonly path?: string;
  readonly prepare?: (api: MockApi) => unknown;
  readonly act?: (page: Page) => Promise<void>;
}

export const views = {
  'sign-in': { path: '/sign-in', prepare: (api) => api.signedOut() },
  'overview-empty': { prepare: (api) => api.boards() },
  'overview-few': { prepare: (api) => api.boards(...few) },
  'overview-200': {
    prepare: (api) =>
      api.on('GET /api/boards', ({ url }) => ({
        body: url.searchParams.has('cursor')
          ? { items: many.slice(100), next: null }
          : { items: many.slice(0, 100), next: 'second' },
      })),
  },
  'person-menu': {
    prepare: (api) => api.boards(...few),
    act: async (page) => {
      await page.getByRole('button', { name: /settings/ }).click();
      await expect(page.getByText('Switch person')).toBeVisible();
    },
  },
  share: {
    prepare: (api) =>
      api.boards(...few).on('GET /api/boards/*/access', () => ({
        body: accessList({ person: persons.jonas, right: 'edit' }),
      })),
    act: async (page) => {
      await page
        .getByRole('button', { name: /^Share/ })
        .first()
        .click();
      await page.getByLabel('Add a person').click();
      await page.getByRole('option', { name: 'Aylin Torun' }).click();
      await expect(page.getByRole('button', { name: 'Give access' })).toBeVisible();
    },
  },
} satisfies Readonly<Record<string, View>>;

/** Shows a view of invented content as somebody with this look would see it. */
export async function openView(
  page: Page,
  api: MockApi,
  name: keyof typeof views,
  { colorScheme, width, height, language }: Look,
): Promise<void> {
  const view: View = views[name];
  await page.clock.setFixedTime(noon);
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
  await page.setViewportSize({ width, height });
  view.prepare?.(api);
  await page.goto(view.path ?? '/', { waitUntil: 'networkidle' });
  await view.act?.(page);
  if (language !== undefined) await speak(page, language);
  await page.evaluate(() => document.fonts.ready);
}
