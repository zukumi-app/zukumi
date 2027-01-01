import { expect, type Page } from '@playwright/test';
import { tooSmall } from '../board-page.ts';
import { expectAccessible, overflow, selectOption, test } from '../fixtures.ts';
import { accessList, board, persons, problem, type MockApi } from '../mock-api.ts';

const linkId = '00000000-0000-4000-8000-000000000501';
const guest = {
  id: '00000000-0000-4000-8000-000000000601',
  name: 'Pia Lindgren',
  color: 'berry',
  label: 'guest',
};
const link = {
  id: linkId,
  right: 'comment',
  expiresAt: '2099-05-04T10:30:00.000Z',
  createdBy: persons.mira,
  usedBy: 3,
  state: 'active',
};
/** What the organization allows unless it has decided otherwise. */
const limits = { right: 'edit', days: 90 };

/** Leaves the last copied text where the test finds it. Real clipboards ask for permission. */
async function watchClipboard(page: Page, isAllowed = true): Promise<() => Promise<string>> {
  let copied = '';
  await page.exposeFunction('keepCopied', (text: string) => {
    copied = text;
  });
  await page.addInitScript((mayCopy) => {
    navigator.clipboard.write = async ([item]) => {
      if (!mayCopy) throw new DOMException('denied', 'NotAllowedError');
      const text = await (await item?.getType('text/plain'))?.text();
      await keepCopied(text);
    };
  }, isAllowed);
  return async () => Promise.resolve(copied);
}

function shareLinks(api: MockApi, links: unknown[] = [], people: unknown[] = []): void {
  api
    .boards(board(1, { name: 'Tool wall' }))
    .on('GET /api/boards/*/links', () => ({ body: { links, people, limits } }))
    .on('POST /api/boards/*/links', () => ({
      status: 201,
      body: { link, token: 'new-secret' },
    }))
    .on('POST /api/boards/*/links/*/replace', () => ({
      status: 201,
      body: { link, token: 'next-secret' },
    }))
    .on('PUT /api/boards/*/links/*', () => ({ status: 204 }))
    .on('DELETE /api/boards/*/links/*', () => ({ status: 204 }))
    .on('DELETE /api/boards/*/guests/*', () => ({ status: 204 }));
}

async function openDialog(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Share Tool wall' }).click();
  await expect(page.getByRole('heading', { name: 'Link', exact: true })).toBeVisible();
}

test('ZUG-04 AK1: with one click on "Copy link" should create a link and copy it', async ({
  quietPage,
  api,
  baseURL,
}) => {
  const copied = await watchClipboard(quietPage);
  shareLinks(api);
  await openDialog(quietPage);

  await quietPage.getByRole('button', { name: 'Copy link' }).click();

  await expect(quietPage.getByText('Link copied.')).toBeVisible();
  await expect.poll(copied).toBe(`${baseURL ?? ''}/join#new-secret`);
  const created = api.requests.find(({ method }) => method === 'POST')?.body;
  expect(created).toMatchObject({ right: 'comment', afterwards: 'view' });
  const days = (Date.parse(String(created?.['expiresAt'])) - Date.now()) / 86_400_000;
  expect(days).toBeCloseTo(90, 1);
});

/** The server lists the links it has made, so that the dialog finds them again. */
function keepLinks(api: MockApi): void {
  const made: unknown[] = [];
  shareLinks(api, made);
  api.on('POST /api/boards/*/links', ({ body }) => {
    const id = linkId.replace(/..$/, String(made.length + 10));
    // From the end that was asked for on, the link only allows viewing.
    const { right, expiresAt } = body;
    made.push({ ...link, ...body, chosenRight: right, viewOnlyFrom: expiresAt, id });
    return { status: 201, body: { link: made.at(-1), token: `secret-${String(made.length)}` } };
  });
}

test('ZUG-04 AK1: with "Copy link" clicked again later should copy the same link and make no other', async ({
  quietPage,
  api,
  baseURL,
}) => {
  const copied = await watchClipboard(quietPage);
  keepLinks(api);
  await openDialog(quietPage);
  await quietPage.getByRole('button', { name: 'Copy link' }).click();
  await expect(quietPage.getByText('Link copied.')).toBeVisible();
  await quietPage.keyboard.press('Escape');
  await quietPage.getByRole('button', { name: 'Share Tool wall' }).click();

  await quietPage.getByRole('button', { name: 'Copy link' }).click();

  await expect(quietPage.getByText('Link copied.')).toBeVisible();
  await expect.poll(copied).toBe(`${baseURL ?? ''}/join#secret-1`);
  await expect(
    quietPage.getByRole('list', { name: 'Valid links' }).getByRole('listitem'),
  ).toHaveCount(1);
  expect(api.requests.filter(({ method }) => method === 'POST')).toHaveLength(1);
});

test('ZUG-04: with a list of links that cannot be read should copy none and say why', async ({
  quietPage,
  api,
}) => {
  await watchClipboard(quietPage);
  keepLinks(api);
  await openDialog(quietPage);
  await quietPage.getByRole('button', { name: 'Copy link' }).click();
  await expect(quietPage.getByText('Link copied.')).toBeVisible();
  api.on('GET /api/boards/*/links', () => problem(503, 'unavailable'));

  await quietPage.getByRole('button', { name: 'Copy link' }).click();

  await expect(quietPage.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expect(quietPage.getByText('Link copied.')).toHaveCount(0);
  await expect(quietPage.getByLabel('Address of the link')).toHaveCount(0);
});

test('BAR-04 AK3: with the link copied should keep the focus, so that Escape closes the dialog', async ({
  quietPage,
  api,
}) => {
  await watchClipboard(quietPage);
  shareLinks(api);
  await openDialog(quietPage);
  await quietPage.getByRole('button', { name: 'Copy link' }).click();
  await expect(quietPage.getByText('Link copied.')).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'Copy link' })).toBeFocused();

  await quietPage.keyboard.press('Escape');

  await expect(quietPage.getByRole('dialog')).toHaveCount(0);
});

test('ZUG-04: with another right and time chosen should create the link with them', async ({
  quietPage,
  api,
}) => {
  await watchClipboard(quietPage);
  shareLinks(api);
  await openDialog(quietPage);
  await selectOption(quietPage, 'People with the link', 'Can edit');
  await quietPage.getByLabel('Valid for (days)').fill('12');
  await selectOption(quietPage, 'After that', 'No access');

  await quietPage.getByRole('button', { name: 'Copy link' }).click();

  await expect(quietPage.getByText('Link copied.')).toBeVisible();
  const created = api.requests.find(({ method }) => method === 'POST')?.body;
  expect(created).toMatchObject({ right: 'edit', afterwards: 'none' });
  const days = (Date.parse(String(created?.['expiresAt'])) - Date.now()) / 86_400_000;
  expect(days).toBeCloseTo(12, 1);
});

test('ZUG-04: with a link changed should send the new terms and return to the button', async ({
  quietPage,
  api,
}) => {
  shareLinks(api, [link]);
  await openDialog(quietPage);
  const entry = quietPage.getByRole('list', { name: 'Valid links' }).getByRole('listitem');
  await entry.getByRole('button', { name: 'Change' }).click();
  await entry.getByRole('combobox', { name: 'People with the link' }).click();
  await quietPage.getByRole('option', { name: 'Can view' }).click();

  await entry.getByRole('button', { name: 'Save' }).click();

  await expect(entry.getByRole('button', { name: 'Change' })).toBeFocused();
  const changed = api.requests.find(({ method }) => method === 'PUT')?.body;
  expect(changed).toEqual({ right: 'view', expiresAt: link.expiresAt, afterwards: 'none' });
});

test('ZUG-04: with tighter rules of the organisation should offer nothing beyond them', async ({
  quietPage,
  api,
}) => {
  shareLinks(api);
  api.on('GET /api/boards/*/links', () => ({
    body: { links: [], people: [], limits: { right: 'comment', days: 14 } },
  }));
  await openDialog(quietPage);

  await expect(quietPage.getByLabel('Valid for (days)')).toHaveValue('14');
  await quietPage.getByLabel('Valid for (days)').fill('15');
  await quietPage.getByRole('button', { name: 'Copy link' }).click();

  await expect(quietPage.getByText('Enter a whole number from 1 to 14.')).toBeVisible();
  await quietPage.getByRole('combobox', { name: 'People with the link' }).click();
  await expect(quietPage.getByRole('option')).toHaveText(['Can view', 'Can comment']);
});

test('with a clipboard that refuses should show the link to copy it by hand', async ({
  quietPage,
  api,
  baseURL,
}) => {
  await watchClipboard(quietPage, false);
  shareLinks(api);
  await openDialog(quietPage);

  await quietPage.getByRole('button', { name: 'Copy link' }).click();

  await expect(quietPage.getByText('The link could not be copied.')).toBeVisible();
  await expect(quietPage.getByLabel('Address of the link')).toHaveValue(
    `${baseURL ?? ''}/join#new-secret`,
  );
});

test('ZUG-04 AK1: with a link in use should show right, expiry and how many used it', async ({
  quietPage,
  api,
}) => {
  shareLinks(api, [link]);

  await openDialog(quietPage);

  const entry = quietPage.getByRole('list', { name: 'Valid links' }).getByRole('listitem');
  await expect(entry).toContainText('Can comment');
  await expect(entry).toContainText('Valid until 4 May 2099');
  await expect(entry).toContainText('Used by 3 people');
});

test('ZUG-04 AK3: with a link to revoke should first say how many lose access', async ({
  quietPage,
  api,
}) => {
  shareLinks(api, [link], [{ person: guest, right: 'comment', link: linkId }]);
  await openDialog(quietPage);
  await quietPage.getByRole('button', { name: 'Revoke' }).click();
  await expect(quietPage.getByText('1 person will lose access at once.')).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'Cancel' })).toBeFocused();
  api.on('GET /api/boards/*/links', () => ({
    body: { links: [], people: [], limits },
  }));

  await quietPage.getByRole('button', { name: 'Revoke link' }).click();

  await expect(quietPage.getByRole('list', { name: 'Valid links' })).toHaveCount(0);
  await expect(quietPage.getByRole('heading', { name: 'Link', exact: true })).toBeFocused();
  expect(api.requests.some(({ method }) => method === 'DELETE')).toBe(true);
});

test('ZUG-04 AK3: with somebody who keeps a smaller right should say so and show it after revoking', async ({
  quietPage,
  api,
}) => {
  const through = { right: 'edit', link: linkId };
  shareLinks(
    api,
    [link],
    [
      { person: guest, ...through, withoutLink: 'none' },
      { person: persons.aylin, ...through, withoutLink: 'view' },
    ],
  );
  api.on('GET /api/boards/*/access', () => ({
    body: accessList({ person: persons.aylin, right: 'edit', source: 'link' }),
  }));
  await openDialog(quietPage);
  await quietPage.getByRole('button', { name: 'Revoke' }).click();
  await expect(
    quietPage.getByText(
      '1 person will lose access at once. 1 person keeps access, but can do less.',
    ),
  ).toBeVisible();
  api.on('GET /api/boards/*/links', () => ({ body: { links: [], people: [], limits } }));
  api.on('GET /api/boards/*/access', () => ({
    body: accessList({ person: persons.aylin, right: 'view' }),
  }));

  await quietPage.getByRole('button', { name: 'Revoke link' }).click();

  await expect(quietPage.getByRole('combobox', { name: 'Access for Aylin Torun' })).toHaveText(
    'Can view',
  );
});

test('ZUG-06 AK7: with a guest removed should warn and offer to replace the link', async ({
  quietPage,
  api,
}) => {
  const copied = await watchClipboard(quietPage);
  shareLinks(api, [link], [{ person: guest, right: 'comment', link: linkId }]);
  await openDialog(quietPage);
  api.on('GET /api/boards/*/links', () => ({ body: { links: [link], people: [], limits } }));
  await quietPage.getByRole('button', { name: 'Remove Pia Lindgren (guest)' }).click();
  await expect(quietPage.getByText('Pia Lindgren (guest) no longer has access.')).toBeVisible();
  await expect(quietPage.getByRole('heading', { name: 'Link', exact: true })).toBeFocused();
  await expect(
    quietPage.getByText('With the same link, this person can come back under another name.'),
  ).toBeVisible();

  await quietPage.getByRole('button', { name: 'Replace link' }).click();

  await expect(quietPage.getByText('Link copied.')).toBeVisible();
  await expect.poll(copied).toContain('/join#next-secret');
});

test('ZUG-12 AK1, AK2: with people from both ways should say who has access and why', async ({
  quietPage,
  api,
}) => {
  shareLinks(api, [link], [{ person: guest, right: 'comment', link: linkId }]);
  api.on('GET /api/boards/*/access', () => ({
    body: accessList({ person: persons.jonas, right: 'edit' }),
  }));

  await openDialog(quietPage);

  await expect(quietPage.getByRole('dialog')).toHaveAccessibleDescription(
    'You and 2 other people have access. Anyone with a valid link can view the board and comment.',
  );
  await expect(quietPage.getByRole('listitem').filter({ hasText: 'Jonas Perlich' })).toContainText(
    'Added to this board',
  );
  await expect(quietPage.getByRole('listitem').filter({ hasText: 'Pia Lindgren' })).toContainText(
    'Joined with a link',
  );
});

test('ZUG-12 AK2: with an account that came through a link should say so and offer to keep it out', async ({
  quietPage,
  api,
}) => {
  shareLinks(api, [link], [{ person: persons.aylin, right: 'comment', link: linkId }]);
  api.on('GET /api/boards/*/access', () => ({
    body: accessList({ person: persons.aylin, right: 'comment', source: 'link' }),
  }));

  await openDialog(quietPage);

  await expect(quietPage.getByRole('listitem').filter({ hasText: 'Aylin Torun' })).toContainText(
    'Joined with a link',
  );
  await expect(quietPage.getByRole('button', { name: 'Remove Aylin Torun' })).toHaveCount(0);
  await quietPage.getByRole('combobox', { name: 'Access for Aylin Torun' }).click();
  await expect(quietPage.getByRole('option', { name: 'No access' })).toBeVisible();
});

test('ZUG-12 AK1: with guests nobody can count should not claim that only the owner has access', async ({
  quietPage,
  api,
}) => {
  shareLinks(api);
  api.on('GET /api/boards/*/access', () => ({
    body: { memberDefault: null, memberCount: 0, entries: [] },
  }));
  api.on('GET /api/boards/*/links', () => problem(503, 'unavailable'));
  await quietPage.goto('/');
  const answered = quietPage.waitForResponse('**/api/boards/*/links');
  await quietPage.getByRole('button', { name: 'Share Tool wall' }).click();
  await answered;

  await expect(quietPage.getByRole('list', { name: 'People with access' })).toBeVisible();
  await expect(quietPage.getByText('Only you have access.')).toHaveCount(0);
});

test('with a server that offers no links should show the dialog without them', async ({
  quietPage,
  api,
}) => {
  shareLinks(api);
  api.on('GET /api/boards/*/links', () => problem(404, 'not_found'));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Share Tool wall' }).click();

  await expect(quietPage.getByRole('list', { name: 'People with access' })).toBeVisible();
  await expect(quietPage.getByRole('heading', { name: 'Link', exact: true })).toHaveCount(0);
  await expect(quietPage.getByRole('alert')).toHaveCount(0);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`BAR-08 AK1: with links on a phone in ${colorScheme} should fit and have no violation`, async ({
    quietPage,
    api,
  }) => {
    await watchClipboard(quietPage);
    shareLinks(api, [link], [{ person: guest, right: 'comment', link: linkId }]);
    await quietPage.setViewportSize({ width: 390, height: 844 });
    await quietPage.emulateMedia({ colorScheme });
    await openDialog(quietPage);
    await quietPage.getByRole('button', { name: 'Copy link' }).click();
    await expect(quietPage.getByText('Link copied.')).toBeVisible();

    await quietPage.getByRole('button', { name: 'Revoke' }).click();
    // The pointer rests on it, which changes its colour.
    await quietPage.getByRole('button', { name: 'Revoke link' }).hover();

    await expectAccessible(quietPage);
    expect(await overflow(quietPage)).toBe(0);
    expect(await tooSmall(quietPage, 24)).toEqual([]);
  });
}
