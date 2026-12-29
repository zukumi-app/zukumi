import { expect, type Page } from '@playwright/test';
import { tooSmall } from '../board-page.ts';
import { expectAccessible, overflow, selectOption, test } from '../fixtures.ts';
import { board, organization, persons, preferences, problem, type MockApi } from '../mock-api.ts';

const boardId = String(board(1)['id']);
const openInvitation = {
  state: 'open',
  boardName: 'Tool wall',
  invitedBy: 'Jonas Perlich',
  right: 'edit',
  guests: 'allowed',
  defaultLanguage: 'en',
  you: 'unknown',
};

function invite(api: MockApi, more: Record<string, unknown> = {}): void {
  api
    .signedOut()
    .on('POST /api/invitations', () => ({ body: { ...openInvitation, ...more } }))
    .on('POST /api/invitations/accept', () => ({ body: { board: boardId } }))
    .on('POST /api/guest', () => ({ body: { board: boardId } }));
}

function bodiesOf(api: MockApi, path: string): unknown[] {
  return api.requests.filter((request) => request.path === path).map(({ body }) => body);
}

async function openLink(page: Page): Promise<void> {
  await page.goto('/join#secret-part');
}

test('ZUG-06 AK1: with a valid link should join with a name and one more action', async ({
  quietPage,
  api,
}) => {
  invite(api);
  await openLink(quietPage);
  await expect(quietPage.getByRole('heading', { name: 'Tool wall' })).toBeVisible();
  await expect(quietPage.getByLabel('What is your name?')).toBeFocused();

  await quietPage.keyboard.type('Pia Lindgren');
  await quietPage.keyboard.press('Enter');

  await expect.poll(() => bodiesOf(api, '/api/guest')).toHaveLength(1);
  expect(bodiesOf(api, '/api/guest')).toEqual([
    { token: 'secret-part', name: 'Pia Lindgren', language: 'en' },
  ]);
});

test('ZUG-06 AK1: with the storage of the tab full should still join', async ({
  quietPage,
  api,
}) => {
  invite(api);
  await quietPage.goto('/sign-in', { waitUntil: 'networkidle' });
  await quietPage.evaluate(() => {
    for (let size = 2 ** 23; size >= 1; size /= 2) {
      try {
        sessionStorage.setItem(`filler-${String(size)}`, 'x'.repeat(size));
      } catch {
        // The next half may still fit.
      }
    }
  });
  await openLink(quietPage);
  await expect(quietPage.getByLabel('What is your name?')).toBeFocused();

  await quietPage.keyboard.type('Pia Lindgren');
  await quietPage.keyboard.press('Enter');

  await expect.poll(() => bodiesOf(api, '/api/guest')).toHaveLength(1);
});

test('VWC-02 AK1: with a domain that is not allowed should say whom to ask', async ({
  quietPage,
  api,
}) => {
  invite(api, { you: 'signed_in' });
  api
    .on('GET /api/me', () => ({ body: me }))
    .on('POST /api/invitations/accept', () => problem(403, 'domain_not_allowed'));
  await openLink(quietPage);

  await quietPage.getByRole('button', { name: 'Join' }).click();

  await expect(quietPage.getByRole('alert')).toContainText('Ask Jonas Perlich what to do.');
});

test('ZUG-04 AK4: with a link opened should remove the secret from the address', async ({
  quietPage,
  api,
}) => {
  invite(api);
  const addresses: string[] = [];
  quietPage.on('request', (request) => addresses.push(request.url()));

  await openLink(quietPage);

  await expect(quietPage).toHaveURL(/\/join$/);
  await expect(quietPage.getByRole('heading', { name: 'Tool wall' })).toBeVisible();
  expect(bodiesOf(api, '/api/invitations')).toEqual([{ token: 'secret-part' }]);
  expect(addresses.filter((address) => new URL(address).search.includes('secret'))).toEqual([]);
});

test('with the page reloaded should still know the invitation', async ({ quietPage, api }) => {
  invite(api);
  await openLink(quietPage);
  await expect(quietPage).toHaveURL(/\/join$/);
  await expect(quietPage.getByRole('heading', { name: 'Tool wall' })).toBeVisible();
  // Firefox reports a typeface whose loading the reload interrupts.
  await quietPage.evaluate(() => document.fonts.ready);

  await quietPage.reload();

  await expect(quietPage.getByRole('heading', { name: 'Tool wall' })).toBeVisible();
});

test('ZUG-06 AK1: with no name should ask for one and stay', async ({ quietPage, api }) => {
  invite(api);
  await openLink(quietPage);

  await quietPage.getByRole('button', { name: 'Join' }).click();

  await expect(quietPage.getByText('Enter a name.')).toBeVisible();
  expect(bodiesOf(api, '/api/guest')).toEqual([]);
});

test('ZUG-04 AK2: with an ended link should name whom to ask and nothing about the board', async ({
  quietPage,
  api,
}) => {
  invite(api);
  api.on('POST /api/invitations', () => ({ body: { state: 'ended', contact: 'Jonas Perlich' } }));

  await openLink(quietPage);

  await expect(
    quietPage.getByRole('heading', { name: 'This link is no longer valid' }),
  ).toBeVisible();
  await expect(quietPage.getByText('Ask Jonas Perlich for a new link.')).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'Join' })).toHaveCount(0);
});

test('with a link that ends before joining should say so', async ({ quietPage, api }) => {
  invite(api);
  await openLink(quietPage);
  await quietPage.getByLabel('What is your name?').fill('Pia Lindgren');
  api
    .on('POST /api/guest', () => problem(409, 'link_ended'))
    .on('POST /api/invitations', () => ({ body: { state: 'ended', contact: 'Jonas Perlich' } }));

  await quietPage.getByRole('button', { name: 'Join' }).click();

  await expect(
    quietPage.getByRole('heading', { name: 'This link is no longer valid' }),
  ).toBeVisible();
});

test('ZUG-06 AK3: with a name of invisible characters should ask for another one', async ({
  quietPage,
  api,
}) => {
  invite(api);
  await openLink(quietPage);
  await quietPage.getByLabel('What is your name?').fill('Pia\u202E');

  await quietPage.getByRole('button', { name: 'Join' }).click();

  await expect(quietPage.getByText('characters that others cannot see')).toBeVisible();
  expect(bodiesOf(api, '/api/guest')).toEqual([]);
});

test('with a full board should say so and keep the name', async ({ quietPage, api }) => {
  invite(api);
  api.on('POST /api/guest', () => problem(409, 'too_many_guests'));
  await openLink(quietPage);
  await quietPage.getByLabel('What is your name?').fill('Pia Lindgren');

  await quietPage.getByRole('button', { name: 'Join' }).click();

  await expect(quietPage.getByRole('alert')).toContainText('too many guests');
  await expect(quietPage.getByLabel('What is your name?')).toHaveValue('Pia Lindgren');
});

test('with an unknown link should help to find the right one', async ({ quietPage, api }) => {
  invite(api);
  api.on('POST /api/invitations', () => problem(404, 'not_found'));

  await openLink(quietPage);

  await expect(quietPage.getByRole('heading', { name: 'This link does not work' })).toBeVisible();
});

test('with too many attempts should explain it and offer another one', async ({
  quietPage,
  api,
}) => {
  invite(api);
  api.on('POST /api/invitations', () => problem(429, 'rate_limited'));
  await openLink(quietPage);
  await expect(quietPage.getByRole('alert')).toContainText('Too many requests');
  api.on('POST /api/invitations', () => ({ body: openInvitation }));

  await quietPage.getByRole('button', { name: 'Try again' }).click();

  await expect(quietPage.getByRole('heading', { name: 'Tool wall' })).toBeVisible();
});

test('ZUG-06 AK6: with guests switched off should lead through the sign-in back to the link', async ({
  quietPage,
  api,
}) => {
  invite(api, { guests: 'sign_in_first' });
  await openLink(quietPage);
  await expect(quietPage.getByLabel('What is your name?')).toHaveCount(0);
  await quietPage.getByRole('button', { name: 'Sign in' }).click();
  api.on('POST /api/invitations', () => ({ body: { ...openInvitation, you: 'signed_in' } }));

  await quietPage.getByRole('button', { name: /Mira Sandhoff/ }).click();

  await expect(quietPage.getByText('You are signed in as Mira Sandhoff.')).toBeVisible();
  await expect(quietPage).toHaveURL(/\/join$/);
});

test('ZUG-06 AK1: with a server that takes long should say that the board opens', async ({
  quietPage,
  api,
}) => {
  invite(api);
  await openLink(quietPage);
  const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
  await quietPage.route('**/api/guest', async (route) => {
    await isWanted;
    await route.fallback();
  });
  await quietPage.getByLabel('What is your name?').fill('Pia Lindgren');

  await quietPage.keyboard.press('Enter');

  await expect(quietPage.getByText('Opening the board …')).toBeVisible();
  letCome(undefined);
  await expect(quietPage).toHaveURL(new RegExp(`/boards/${boardId}$`));
});

test('with an account should join with one click', async ({ quietPage, api }) => {
  invite(api, { you: 'signed_in' });
  api.on('GET /api/me', () => ({ body: me }));
  await openLink(quietPage);

  await quietPage.getByRole('button', { name: 'Join' }).click();

  await expect(quietPage).toHaveURL(new RegExp(`/boards/${boardId}$`));
  expect(bodiesOf(api, '/api/invitations/accept')).toEqual([{ token: 'secret-part' }]);
});

test('ZUG-06 AK4: with a guest who comes back should lead straight to the board', async ({
  quietPage,
  api,
}) => {
  invite(api, { you: 'guest_of_this_link' });
  api.on('GET /api/me', () => ({ body: me }));

  await openLink(quietPage);

  await expect(quietPage).toHaveURL(new RegExp(`/boards/${boardId}$`));
});

test('ZUG-06 AK8: with an invitation should show the privacy notice before joining', async ({
  quietPage,
  api,
}) => {
  invite(api);
  await openLink(quietPage);
  await expect(quietPage.getByText('Zukumi stores your name')).toBeVisible();
  await quietPage.getByLabel('What is your name?').fill('Pia Lindgren');

  await quietPage.getByRole('link', { name: 'Read the privacy notice' }).click();

  await expect(quietPage.getByRole('heading', { name: 'Privacy notice' })).toBeVisible();
  await quietPage.getByRole('button', { name: 'Back' }).click();
  await expect(quietPage.getByLabel('What is your name?')).toHaveValue('Pia Lindgren');
});

test('SPR-02 AK2, AK3: with another language chosen should keep the name and join in it', async ({
  quietPage,
  api,
}) => {
  invite(api);
  await openLink(quietPage);
  await quietPage.getByLabel('What is your name?').fill('Pia Lindgren');

  await selectOption(quietPage, 'Language', 'Deutsch');

  await expect(quietPage.getByLabel('Wie heißen Sie?')).toHaveValue('Pia Lindgren');
  await quietPage.getByRole('button', { name: 'Mitmachen' }).click();
  await expect
    .poll(() => bodiesOf(api, '/api/guest'))
    .toEqual([{ token: 'secret-part', name: 'Pia Lindgren', language: 'de' }]);
});

test('SPR-02 AK1: with links of two organisations should open each in its language as long as none is chosen', async ({
  quietPage,
  api,
  context,
}) => {
  invite(api, { defaultLanguage: 'de' });
  await openLink(quietPage);
  await expect(quietPage.getByLabel('Wie heißen Sie?')).toBeVisible();
  expect(await context.cookies()).toEqual([]);

  // Leaving while the page still loads files is an error in Firefox.
  await quietPage.waitForLoadState('networkidle');

  // A language that is only suggested must not stay for the next link.
  invite(api, { defaultLanguage: 'en' });
  await quietPage.goto('/privacy', { waitUntil: 'networkidle' });
  await openLink(quietPage);

  await expect(quietPage.getByLabel('What is your name?')).toBeVisible();
  await expect(quietPage.locator('html')).toHaveAttribute('lang', 'en');
});

test('SPR-02 AK1, AK2: with English chosen for a German board should open the next link in English', async ({
  quietPage,
  api,
}) => {
  invite(api, { defaultLanguage: 'de' });
  await openLink(quietPage);
  await expect(quietPage.getByLabel('Wie heißen Sie?')).toBeVisible();
  await selectOption(quietPage, 'Sprache', 'English');
  await expect(quietPage.getByLabel('What is your name?')).toBeVisible();

  // A new tab knows only what the device remembers.
  await quietPage.evaluate(() => {
    sessionStorage.clear();
  });
  // Leaving while the page still loads files is an error in Firefox.
  await quietPage.waitForLoadState('networkidle');
  await quietPage.goto('/privacy', { waitUntil: 'networkidle' });
  await openLink(quietPage);

  await expect(quietPage.getByLabel('What is your name?')).toBeVisible();
  await expect(quietPage.locator('html')).toHaveAttribute('lang', 'en');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`BAR-08 AK1: with a phone in ${colorScheme} should fit and have no violation`, async ({
    quietPage,
    api,
  }) => {
    invite(api, { boardName: 'Lending process, from the first question to the return' });
    await quietPage.setViewportSize({ width: 390, height: 844 });
    await quietPage.emulateMedia({ colorScheme });

    await openLink(quietPage);

    await expect(quietPage.getByLabel('What is your name?')).toBeVisible();
    await expectAccessible(quietPage);
    expect(await overflow(quietPage)).toBe(0);
    expect(await tooSmall(quietPage, 24)).toEqual([]);
  });
}

const me = {
  person: persons.mira,
  role: 'member',
  board: null,
  sessionExpiresAt: '2099-01-01T00:00:00.000Z',
  organization,
  preferences,
};
