import { expect, type Page } from '@playwright/test';
import { expectAccessible, selectOption, test } from '../fixtures.ts';
import { board, persons, problem, type MockApi } from '../mock-api.ts';

type Person = Record<'id' | 'name' | 'color', string> & { readonly label: null };

function entry(person: Person, right: string) {
  return { person, right, source: 'board_entry', entry: right, canReturn: true };
}

const addressOf = (name: string) => `${name.toLowerCase().replace(' ', '.')}@example.org`;

const invitations = (api: MockApi) =>
  api.requests.filter(({ path }) => path.endsWith('/invitations')).map(({ body }) => body);

/** The server keeps the entries, so that the dialog finds its own changes again. */
async function openDialog(
  page: Page,
  api: MockApi,
  ...given: ReturnType<typeof entry>[]
): Promise<void> {
  const entries = new Map(given.map((listed) => [listed.person.id, listed]));
  const idIn = (url: URL) => url.pathname.split('/').at(-1) ?? '';
  api
    .boards(board(1, { name: 'Tool wall' }))
    .on('GET /api/boards/*/access', () => ({
      body: { memberDefault: null, memberCount: 0, entries: [...entries.values()] },
    }))
    .on('PUT /api/boards/*/access/*', ({ url, body }) => {
      const person = Object.values(persons).find(({ id }) => id === idIn(url));
      if (person !== undefined) entries.set(person.id, entry(person, String(body['right'])));
      return { status: 204 };
    })
    .on('POST /api/boards/*/invitations', ({ body }) => {
      const person = Object.values(persons).find(
        ({ id, name }) => id === body['person'] || addressOf(name) === body['email'],
      );
      if (person === undefined) return problem(400, 'unknown_person');
      const right = entries.get(person.id)?.right ?? String(body['right']);
      entries.set(person.id, entry(person, right));
      return { body: { person, right } };
    })
    .on('DELETE /api/boards/*/access/*', ({ url }) => {
      entries.delete(idIn(url));
      return { status: 204 };
    });
  await page.goto('/');
  await page.getByRole('button', { name: 'Share Tool wall' }).click();
  await expect(page.getByRole('list', { name: 'People with access' })).toBeVisible();
}

test('ZUG-09 AK2: with a person chosen should say what they will see before giving access', async ({
  quietPage,
  api,
}) => {
  api.on('GET /api/boards/*/links', () => ({
    body: { links: [], people: [], limits: { right: 'edit', days: 30 } },
  }));
  await openDialog(quietPage, api);
  await expect(quietPage.getByText('Only you have access.')).toBeVisible();
  await quietPage.getByLabel('Add a person').click();
  await quietPage.getByRole('option', { name: 'Aylin Torun' }).click();
  await expect(quietPage.getByText('Aylin Torun will see everything on this board')).toBeVisible();

  await quietPage.getByRole('button', { name: 'Add', exact: true }).click();

  await expect(quietPage.getByText('You and 1 other person have access.')).toBeVisible();
  expect(invitations(api)).toEqual([{ person: persons.aylin.id, right: 'edit' }]);
});

test('ZUG-09 AK2: with an invitation that takes long should name the person, send it once and need no list for it', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api);
  const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
  await quietPage.route('**/api/boards/*/invitations', async (route) => {
    await isWanted;
    await route.fallback();
  });
  await quietPage.getByLabel('Add a person').click();
  await quietPage.getByRole('option', { name: 'Aylin Torun' }).click();
  const give = quietPage.getByRole('button', { name: 'Add', exact: true });

  await give.click();

  await expect(quietPage.getByText('Inviting Aylin Torun …')).toBeVisible();
  await give.click({ force: true });
  await quietPage.route('**/api/boards/*/access', () => Promise.withResolvers<never>().promise);
  letCome(undefined);
  await expect(quietPage.getByRole('list', { name: 'People with access' })).toContainText(
    'Aylin Torun',
  );
  expect(invitations(api)).toHaveLength(1);
});

test('BAR-04 AK3: with access given should move the focus to the next choice', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api);
  await quietPage.getByLabel('Add a person').click();
  await quietPage.getByRole('option', { name: 'Aylin Torun' }).click();

  await quietPage.getByRole('button', { name: 'Add', exact: true }).click();

  await expect(quietPage.getByLabel('Add a person')).toBeFocused();
});

test('ZUG-12 AK3: with a right changed should offer to undo it', async ({ quietPage, api }) => {
  await openDialog(quietPage, api, entry(persons.jonas, 'comment'));
  const right = quietPage.getByRole('combobox', { name: 'Access for Jonas Perlich' });
  await right.click();
  await quietPage.getByRole('option', { name: 'Can edit' }).click();
  await expect(quietPage.getByText('Jonas Perlich: Can edit.')).toBeVisible();

  await quietPage.getByRole('button', { name: 'Undo' }).click();

  await expect(right).toHaveText('Can comment');
  const sent = api.requests.filter(({ method }) => method === 'PUT').map(({ body }) => body);
  expect(sent).toEqual([{ right: 'edit' }, { right: 'comment' }]);
});

test('ZUG-12 AK3: with one of two changes refused should take back only that one', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api, entry(persons.jonas, 'comment'), entry(persons.aylin, 'view'));
  const { promise: isWanted, resolve: letFail } = Promise.withResolvers<undefined>();
  await quietPage.route(`**/access/${persons.jonas.id}*`, async (route) => {
    await isWanted;
    await route.fulfill({ status: 403, json: problem(403, 'forbidden').body });
  });
  await selectOption(quietPage, 'Access for Jonas Perlich', 'Can edit');
  await selectOption(quietPage, 'Access for Aylin Torun', 'Can comment');

  letFail(undefined);

  const rightOf = (name: string) => quietPage.getByRole('combobox', { name: `Access for ${name}` });
  await expect(rightOf('Jonas Perlich')).toHaveText('Can comment');
  await expect(rightOf('Aylin Torun')).toHaveText('Can comment');
  await expect
    .poll(() => api.requests.filter(({ method }) => method === 'PUT').map(({ body }) => body))
    .toEqual([{ right: 'comment' }]);
});

test('ZUG-12 AK3: with access still being taken away when the dialog closes should say so, and why if it is refused', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api, entry(persons.jonas, 'edit'));
  const { promise: isWanted, resolve: letFail } = Promise.withResolvers<undefined>();
  await quietPage.route(`**/access/${persons.jonas.id}*`, async (route) => {
    await isWanted;
    await route.fulfill({ status: 403, json: problem(403, 'forbidden').body });
  });
  await quietPage.getByRole('button', { name: 'Remove Jonas Perlich' }).click();
  await quietPage.keyboard.press('Escape');
  await expect(quietPage.getByRole('dialog')).toHaveCount(0);
  await expect(quietPage.getByText('Saving …')).toBeVisible();

  letFail(undefined);

  await expect(quietPage.getByText('You do not have permission to do this.')).toBeVisible();
  await expect(quietPage.getByText('Saving …')).toHaveCount(0);
});

test('BAR-05 AK1: with a right taken away should say so in a place that screen readers already know', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api, entry(persons.jonas, 'comment'));
  const dialog = quietPage.getByRole('dialog');
  const known = await dialog.getByRole('status').evaluateAll((places) => {
    for (const place of places) place.dataset['known'] = '';
    return places.length;
  });

  await quietPage.getByRole('button', { name: 'Remove Jonas Perlich' }).click();

  await expect(
    dialog.locator('[data-known]', { hasText: 'Jonas Perlich no longer has individual access.' }),
  ).toBeVisible();
  expect(known).toBeGreaterThan(0);
});

/** More people than fit into the dialog. */
const crowd = Array.from({ length: 30 }, (_, index) =>
  entry(
    {
      ...persons.jonas,
      id: `00000000-0000-4000-9000-${String(index).padStart(12, '0')}`,
      name: `Person ${String(index).padStart(2, '0')}`,
    },
    'comment',
  ),
);

test('ZUG-12 AK3: with more people than fit into the dialog should show the way to undo at once', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api, ...crowd);

  await quietPage.getByRole('button', { name: 'Remove Person 00' }).click();

  await expect(quietPage.getByRole('button', { name: 'Undo' })).toBeInViewport({ ratio: 1 });
});

test('ZUG-12 AK3: with a change refused at the end of a long list should show why at once', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api, ...crowd);
  api.on('DELETE /api/boards/*/access/*', () => problem(403, 'forbidden'));

  await quietPage.getByRole('button', { name: 'Remove Person 29' }).click();

  await expect(quietPage.getByRole('alert')).toBeInViewport({ ratio: 1 });
});

test('ZUG-09 AK2: with a name begun should find the person and add them with the keyboard alone', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api);
  const field = quietPage.getByLabel('Add a person');
  await field.pressSequentially('tor');
  await expect(quietPage.getByRole('option')).toHaveText(['Aylin Torun']);

  await quietPage.keyboard.press('Enter');
  await expect(field).toHaveValue('Aylin Torun');
  expect(invitations(api)).toEqual([]);
  await quietPage.keyboard.press('Enter');

  await expect(field).toHaveValue('');
  expect(invitations(api)).toEqual([{ person: persons.aylin.id, right: 'edit' }]);
  await expect(quietPage.getByRole('option')).toHaveCount(0);
});

test('ZUG-09 AK2: with a right chosen should give it to a person as well as to an address', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api);
  await selectOption(quietPage, 'Access for the new person', 'Can view');
  const field = quietPage.getByLabel('Add a person');
  const add = quietPage.getByRole('button', { name: 'Add', exact: true });
  await field.fill('Aylin Torun');
  await quietPage.keyboard.press('Escape');
  await add.click();
  await expect(quietPage.getByText('Aylin Torun: Can view.')).toBeVisible();

  await field.fill(addressOf(persons.jonas.name));
  await add.click();

  await expect(quietPage.getByText('Jonas Perlich: Can view.')).toBeVisible();
  expect(invitations(api)).toEqual([
    { person: persons.aylin.id, right: 'view' },
    { email: addressOf(persons.jonas.name), right: 'view' },
  ]);
});

test('ZUG-09 AK2: with an unknown name should say so', async ({ quietPage, api }) => {
  await openDialog(quietPage, api);
  await quietPage.getByLabel('Add a person').fill('Zacharias');
  await expect(quietPage.getByText('No matching person')).toBeVisible();

  await quietPage.getByRole('button', { name: 'Add', exact: true }).click();

  await expect(quietPage.getByText('Choose a person from the list')).toBeVisible();
  expect(invitations(api)).toEqual([]);
});

test('ZUG-05 AK1: with the address of somebody with an account should give access and say where the person sees it', async ({
  quietPage,
  api,
}) => {
  const namesake = { ...persons.jonas, name: addressOf('Aylin Torun') };
  api.on('GET /api/accounts', () => ({ body: { items: [namesake], next: null } }));
  await openDialog(quietPage, api);
  await quietPage.getByLabel('Add a person').fill('aylin.torun@example.org');
  await expect(quietPage.getByText('People with an account get access at once')).toBeVisible();

  await quietPage.getByRole('button', { name: 'Add', exact: true }).click();

  await expect(quietPage.getByText('Aylin Torun: Can edit.')).toBeVisible();
  await expect(
    quietPage.getByText('You can also send the person the address of the board.'),
  ).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'Copy address of the board' })).toBeVisible();
  expect(invitations(api)).toEqual([{ email: 'aylin.torun@example.org', right: 'edit' }]);
});

test('ZUG-05 AK1: with a clipboard that refuses should leave the address of the board until it is closed', async ({
  quietPage,
  api,
  baseURL,
}) => {
  await quietPage.clock.install();
  await quietPage.addInitScript(() => {
    navigator.clipboard.write = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
  });
  await openDialog(quietPage, api);
  await quietPage.getByLabel('Add a person').fill('aylin.torun@example.org');
  await quietPage.getByRole('button', { name: 'Add', exact: true }).click();
  await quietPage.getByRole('button', { name: 'Copy address of the board' }).click();
  const shown = quietPage.getByText(`Copy the address yourself: ${baseURL ?? ''}/boards/`);
  await expect(shown).toBeVisible();

  await quietPage.clock.runFor(60_000);

  await expect(shown).toBeVisible();
});

for (const [name, address, answer, message] of [
  [
    'nobody has',
    'no.one@example.org',
    'unknown_person',
    'Nobody in your organisation has an account',
  ],
  ['is not allowed', 'a@elsewhere.example', 'domain_not_allowed', 'e-mail domain is not allowed'],
  ['is one too many', 'aylin@example.org', 'rate_limited', 'Try again in an hour'],
] as const) {
  test(`ZUG-05 AK1, VWC-02 AK1: with an address that ${name} should say what helps`, async ({
    quietPage,
    api,
  }) => {
    await openDialog(quietPage, api);
    api.on('POST /api/boards/*/invitations', () => problem(403, answer));
    await quietPage.getByLabel('Add a person').fill(address);

    await quietPage.keyboard.press('Enter');

    await expect(quietPage.getByRole('dialog')).toContainText(message);
    await expect(quietPage.getByLabel('Add a person')).toHaveValue(address);
  });
}

test('ZUG-05 AK1: with too many invitations should say to wait an hour, but not for another change', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api, entry(persons.jonas, 'comment'));
  api
    .on('POST /api/boards/*/invitations', () => problem(429, 'rate_limited'))
    .on('DELETE /api/boards/*/access/*', () => problem(429, 'rate_limited'));
  await quietPage.getByLabel('Add a person').click();
  await quietPage.getByRole('option', { name: 'Aylin Torun' }).click();
  await quietPage.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(quietPage.getByRole('dialog')).toContainText('Try again in an hour');

  await quietPage.getByRole('button', { name: 'Remove Jonas Perlich' }).click();

  await expect(quietPage.getByRole('alert')).toContainText('Try again in a minute');
});

test('ZUG-05 AK1: with an address nobody has should mark only the address as wrong', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api);
  const address = quietPage.getByLabel('Add a person');
  await address.fill('no.one@example.org');

  await quietPage.getByRole('button', { name: 'Add', exact: true }).click();

  await expect(address).toHaveAttribute('aria-invalid', 'true');
  await expect(
    quietPage.getByRole('combobox', { name: 'Access for the new person' }),
  ).not.toHaveAttribute('aria-invalid', 'true');
});

test('ZUG-05 AK1: with an incomplete address should ask for a complete one', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api);
  await quietPage.getByLabel('Add a person').fill('aylin@');

  await quietPage.keyboard.press('Enter');

  await expect(quietPage.getByText('or enter a complete e-mail address.')).toBeVisible();
  expect(invitations(api)).toEqual([]);
});

test('ZUG-12 AK3, VWC-02 AK1: with somebody who could not return should say so before, and offer no undo', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api, { ...entry(persons.jonas, 'comment'), canReturn: false });
  await quietPage.getByRole('button', { name: 'Remove Jonas Perlich' }).click();
  await expect(quietPage.getByText('Jonas Perlich cannot get access again')).toBeVisible();
  expect(api.requests.some(({ method }) => method === 'DELETE')).toBe(false);

  await quietPage.getByRole('button', { name: 'Remove access' }).click();

  await expect(quietPage.getByText('Jonas Perlich no longer has individual access.')).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('ZUG-12 AK3, VWC-02 AK1: with the domains changed meanwhile should say why undoing fails', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api, entry(persons.jonas, 'comment'));
  await quietPage.getByRole('button', { name: 'Remove Jonas Perlich' }).click();
  api.on('PUT /api/boards/*/access/*', () => problem(403, 'domain_not_allowed'));

  await quietPage.getByRole('button', { name: 'Undo' }).click();

  await expect(quietPage.getByRole('dialog')).toContainText('e-mail domain is not allowed');
});

test('ZUG-12 AK3: with access removed should offer to undo it', async ({ quietPage, api }) => {
  await openDialog(quietPage, api, entry(persons.jonas, 'comment'));
  await quietPage.getByRole('button', { name: 'Remove Jonas Perlich' }).click();
  await expect(quietPage.getByText('Jonas Perlich no longer has individual access.')).toBeVisible();

  await quietPage.getByRole('button', { name: 'Undo' }).click();

  await expect(quietPage.getByRole('combobox', { name: 'Access for Jonas Perlich' })).toBeVisible();
  expect(api.requests.findLast(({ method }) => method === 'PUT')?.body).toEqual({
    right: 'comment',
  });
});

test('with a change the server refuses should return to the former right and say so', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api, entry(persons.jonas, 'view'));
  api.on('PUT /api/boards/*/access/*', () => problem(403, 'forbidden'));

  await quietPage.getByRole('combobox', { name: 'Access for Jonas Perlich' }).click();
  await quietPage.getByRole('option', { name: 'Full access' }).click();

  await expect(quietPage.getByRole('alert')).toContainText('You do not have permission');
  await expect(quietPage.getByRole('combobox', { name: 'Access for Jonas Perlich' })).toHaveText(
    'Can view',
  );
});

test('BAR-04 AK3: with the dialog closed should return the focus to its button', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api);

  await quietPage.keyboard.press('Escape');

  await expect(quietPage.getByRole('button', { name: 'Share Tool wall' })).toBeFocused();
});

test('BAR-08 AK1: with the dialog open should have no violation', async ({ quietPage, api }) => {
  await openDialog(quietPage, api, entry(persons.jonas, 'edit'));

  await expectAccessible(quietPage);
});

test('ZUG-12 AK3: with an entry somebody else has changed meanwhile should say so and show what applies now', async ({
  quietPage,
  api,
}) => {
  await openDialog(quietPage, api, entry(persons.jonas, 'view'));
  api
    .on('GET /api/boards/*/access', () => ({
      body: { memberDefault: null, memberCount: 0, entries: [entry(persons.jonas, 'none')] },
    }))
    .on('DELETE /api/boards/*/access/*', () => problem(412, 'version_mismatch'));
  const asked = quietPage.waitForRequest((request) => request.method() === 'DELETE');

  await quietPage.getByRole('button', { name: 'Remove Jonas Perlich' }).click();

  expect(new URL((await asked).url()).searchParams.get('before')).toBe('view');
  await expect(quietPage.getByRole('alert')).toContainText('Someone has changed the board');
  await expect(quietPage.getByRole('combobox', { name: 'Access for Jonas Perlich' })).toHaveText(
    'No access',
  );
});
