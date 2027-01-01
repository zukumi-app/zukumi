import { without } from '@zukumi/model';
import { afterEach, expect, it, vi } from 'vitest';
import { changeEntry } from '../access/routes';
import { ApiError, requestFile } from './request';
import {
  changeBoard,
  createBoard,
  findBoard,
  loadBoard,
  loadPersons,
  savePreferences,
  signInAs,
  signOut,
} from './routes';

const board = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const person = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';
const mira = { id: person, name: 'Mira', color: 'ocean', label: null };
const details = {
  id: board,
  name: 'Tool wall',
  language: 'en',
  place: { type: 'personal', owner: mira },
  needsReason: false,
  isVisit: false,
  isFavorite: false,
  allowsAssigning: false,
  recordsChanges: true,
  right: 'full',
  version: 3,
  view: null,
  authorDisplay: 'on_hover',
  exportRight: 'view',
  startView: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

function answer(...responses: Response[]) {
  const fetched = vi.fn<typeof fetch>();
  for (const response of responses) fetched.mockResolvedValueOnce(response);
  vi.stubGlobal('fetch', fetched);
  return fetched;
}

const pathsOf = (fetched: ReturnType<typeof answer>) => fetched.mock.calls.map(([path]) => path);

const headersOf = (fetched: ReturnType<typeof answer>, call: number) =>
  fetched.mock.calls[call]?.[1]?.headers;

it('BRD-02 AK1: with a repeated creation should carry the same key, so that no second board appears', async () => {
  const fetched = answer(Response.json(details), Response.json(details));

  await createBoard({ name: 'Tool wall', language: 'en' }, 'key-1');
  await createBoard({ name: 'Tool wall', language: 'en' }, 'key-1');

  expect(headersOf(fetched, 0)).toMatchObject({ 'idempotency-key': 'key-1' });
  expect(headersOf(fetched, 1)).toMatchObject({ 'idempotency-key': 'key-1' });
});

it('with a board changed should name the version the change is based on', async () => {
  const fetched = answer(Response.json(details));

  await changeBoard(board, { name: 'Tools' }, 3);

  expect(headersOf(fetched, 0)).toMatchObject({ 'if-match': '"3"' });
});

it('PER-05 AK2: with a setting changed should save it even if the page is left at once', async () => {
  const fetched = answer(new Response(null, { status: 503 }));

  await expect(savePreferences({ grid: 'medium' })).rejects.toMatchObject({ code: 'unavailable' });

  expect(fetched.mock.lastCall?.[1]).toMatchObject({ method: 'PATCH', keepalive: true });
});

const closed = {
  ...{ id: board, name: 'Tool wall', place: details.place },
  ...{ right: 'none', needsReason: true },
};

it('ZUG-10 AK5: with a reason needed should find the name, but not load the board', async () => {
  answer(Response.json(closed), Response.json(closed));

  expect(await findBoard(board)).toEqual(closed);
  await expect(loadBoard(board)).rejects.toMatchObject({ code: 'reason_needed' });
});

it('ZUS-06 AK1: with an older server that knows neither favourites nor the settings for assigning and recording should still open the board', async () => {
  const older = without(details, 'isFavorite', 'allowsAssigning', 'recordsChanges');
  answer(Response.json(older));

  // There, people can always be assigned, and nobody is recorded.
  expect(await loadBoard(board)).toEqual({
    ...older,
    ...{ isFavorite: false, allowsAssigning: true, recordsChanges: false },
  });
});

it('ZUG-03 AK3: with "everywhere" should end all sessions and not only this one', async () => {
  const fetched = answer(new Response(null, { status: 204 }));

  await signOut(true);

  expect(pathsOf(fetched)).toEqual(['/auth/logout-all']);
});

it('ZUG-03 AK2: with a person named should sign out only them', async () => {
  const fetched = answer(new Response(null, { status: 204 }));

  await signOut(false, 'mira');

  expect(fetched).toHaveBeenCalledExactlyOnceWith(
    '/auth/logout',
    expect.objectContaining({ headers: { 'x-zukumi-person': 'mira' } }),
  );
});

const waysToLeave: readonly [string, () => Promise<unknown>, () => Response][] = [
  ['a sign-in', () => signInAs({ person: 'mira' }), () => Response.json({ redirectTo: '/' })],
  ['a sign-out', () => signOut(false), () => new Response(null, { status: 204 })],
  ['a sign-out everywhere', () => signOut(true), () => new Response(null, { status: 204 })],
];

it.each(waysToLeave)(
  'ZUG-03: with %s should ask the server for nothing else, because that could hold up what comes next',
  async (_way, leave, response) => {
    const fetched = answer(response());

    await leave();

    expect(fetched).toHaveBeenCalledOnce();
  },
);

it.each(waysToLeave)('ZUG-03: with %s refused should fail with the reason', async (_way, leave) => {
  const fetched = answer(new Response(null, { status: 503 }));

  await expect(leave()).rejects.toMatchObject({ code: 'unavailable' });

  expect(fetched).toHaveBeenCalledOnce();
});

it('ZUG-02 AK5: with a page to return to should answer where the server leads', async () => {
  answer(Response.json({ redirectTo: `/boards/${board}` }));

  const target = await signInAs({ person: 'mira', returnTo: `/boards/${board}` });

  expect(target).toBe(`/boards/${board}`);
});

it('ZUG-09 AK2: with people on several pages should offer all of them', async () => {
  const jonas = { ...mira, id: board, name: 'Jonas' };
  answer(
    Response.json({ items: [mira], next: 'more' }),
    Response.json({ items: [jonas], next: null }),
  );

  const persons = await loadPersons();

  expect(persons.map(({ name }) => name)).toEqual(['Mira', 'Jonas']);
});

it('ZUG-10 AK1: with access refused by the server should fail with its reason', async () => {
  const problem = { type: 'about:blank', status: 403, code: 'forbidden', requestId: person };
  answer(Response.json(problem, { status: 403 }));

  await expect(changeEntry(board, person, 'edit', { before: 'no_entry' })).rejects.toEqual(
    new ApiError('forbidden', person),
  );
});

it('with a file that stops arriving should say that the connection is gone', async () => {
  const broken = new ReadableStream({
    start: (controller) => {
      controller.error(new TypeError('network'));
    },
  });
  answer(new Response(broken));

  await expect(requestFile('/api/x', new AbortController().signal)).rejects.toMatchObject({
    code: 'offline',
  });
});
