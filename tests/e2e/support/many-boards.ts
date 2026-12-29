import { expect, type Locator, type Page } from '@playwright/test';
import {
  board,
  detailsOf,
  persons,
  problem,
  project,
  team,
  teamPlace,
  type MockApi,
} from '../mock-api.ts';

export const { jonas, aylin } = persons;

const names = ['Garden', 'Lending desk', 'Sewing room', 'Workshop'];

export const others = names.map((name, index) => ({
  ...team,
  id: `00000000-0000-4000-8000-0000000004${String(index).padStart(2, '0')}`,
  name,
}));

export const [garden] = others;

/** So many that they get a place beside the boards. */
export const sixTeams = [
  team,
  ...others,
  { ...team, id: '00000000-0000-4000-8000-000000000450', name: 'Bicycles' },
];

export const many = Array.from({ length: 30 }, (_, index) =>
  board(index + 1, {
    name: index < 3 ? `Cash plan ${String(index + 1)}` : `Board ${String(index + 1)}`,
    place: teamPlace(),
  }),
);

export function answerTeams(api: MockApi, teams: readonly object[]): MockApi {
  return api
    .boards(...many)
    .on('GET /api/teams', () => ({ body: { teams } }))
    .on('GET /api/teams/*', ({ url }) => ({
      body: sixTeams.find(({ id }) => url.pathname.endsWith(id)) ?? team,
    }))
    .on('GET /api/teams/*/projects', () => ({ body: { projects: [project] } }))
    .on('GET /api/boards/*', () => problem(404, 'not_found'));
}

export const placesIn = (page: Page): Locator =>
  page.getByRole('navigation', { name: 'Overview and teams' });

export const listIn = (page: Page): Locator => page.getByRole('region', { name: 'All boards' });

export const bodiesOf = (
  api: MockApi,
  method: string,
  end: string,
): MockApi['requests'][number][] =>
  api.requests.filter((sent) => sent.method === method && sent.path.endsWith(end));

export async function isLeftOf(first: Locator, second: Locator): Promise<boolean> {
  const [one, other] = [await first.boundingBox(), await second.boundingBox()];
  if (one === null || other === null) throw new Error('Something is not on the page');
  return one.x + one.width <= other.x;
}

export async function isAbove(first: Locator, second: Locator): Promise<boolean> {
  const [one, other] = [await first.boundingBox(), await second.boundingBox()];
  if (one === null || other === null) throw new Error('Something is not on the page');
  return one.y + one.height <= other.y;
}

export const idsIn = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

/** The button that arranges a long list on a phone. */
export const phoneChoice = (page: Page): Locator =>
  listIn(page).getByRole('button', { name: 'Filter, sort and select' });

/** On a phone the choice stands in a menu. */
async function startPicking(page: Page): Promise<void> {
  const button = listIn(page).getByRole('button', { name: 'Select', exact: true });
  await expect(button.or(phoneChoice(page))).toBeVisible();
  if (await button.isVisible()) return button.click();
  await phoneChoice(page).click();
  return page.getByRole('menuitem', { name: 'Select', exact: true }).click();
}

export async function pickTwo(page: Page): Promise<void> {
  await startPicking(page);
  await listIn(page).getByRole('checkbox', { name: 'Cash plan 1' }).click();
  await listIn(page).getByRole('checkbox', { name: 'Cash plan 2' }).click();
}

export function answerMoves(api: MockApi): MockApi {
  return answerTeams(api, [team, ...others])
    .on('POST /api/boards/place/preview', ({ body }) => ({
      body: {
        previews: idsIn(body['boards']).map((id, index) => ({
          board: id,
          preview: {
            memberDefault: 'edit',
            gain: index === 0 ? [aylin] : [],
            lose: index === 0 ? [] : [jonas],
            gainCount: index === 0 ? 1 : 0,
            loseCount: index === 0 ? 0 : 1,
          },
        })),
      },
    }))
    .on('PUT /api/boards/*/place', () => ({ body: detailsOf(board(1)) }));
}
