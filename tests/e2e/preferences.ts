import type { Page } from '@playwright/test';
import { answerOf } from './answers.ts';
import { isRecord, recordOf } from '../../scripts/json.ts';

type Values = Record<string, unknown>;
type Changes = Values & { toolDefaults?: Record<string, Values> };

const hasTools = recordOf(isRecord);

/**
 * Keeps the preferences of a page to itself. They belong to the account, which tests running at the
 * same time share. Choices for single tools leave the others as they are. With a picture, the person
 * has this one, whoever they are.
 */
export async function ownPreferences(
  page: Page,
  start: Changes = {},
  picture?: string,
): Promise<void> {
  const { toolDefaults: chosen = {}, ...others } = start;
  // Kept here, because a request of its own could still be running when the test has ended.
  let current: Values = {};
  let changed: Values = others;
  await page.route('**/api/me', async (route) => {
    const response = await route.fetch();
    const { preferences, person, ...me } = await answerOf(response, isRecord);
    if (!isRecord(preferences) || !hasTools(preferences['toolDefaults'])) {
      throw new Error('The person has no preferences');
    }
    const toolDefaults = Object.fromEntries(
      Object.entries(preferences['toolDefaults']).map(([tool, usual]) => [
        tool,
        { ...usual, ...chosen[tool] },
      ]),
    );
    current = { ...preferences, toolDefaults, ...changed };
    const own =
      picture !== undefined && isRecord(person)
        ? { picture, person: { ...person, picture } }
        : { person };
    await route.fulfill({ response, json: { ...me, ...own, preferences: current } });
  });
  await page.route('**/api/me/preferences', async (route) => {
    const change: unknown = route.request().postDataJSON();
    if (!isRecord(change)) throw new Error('This changes no preferences');
    changed = { ...changed, ...change };
    current = { ...current, ...change };
    await route.fulfill({ json: current });
  });
}
