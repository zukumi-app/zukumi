import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { saveNote } from '../presentation/presenter-notes';
import { loadBoards } from './routes';
import { actFor, ApiError, command, request } from './request';

const requestId = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';

afterEach(() => {
  actFor(null);
  vi.unstubAllGlobals();
});

function answer(...responses: (Response | Error)[]) {
  const fetched = vi.fn<typeof fetch>();
  for (const response of responses) {
    if (response instanceof Error) fetched.mockRejectedValueOnce(response);
    else fetched.mockResolvedValueOnce(response);
  }
  vi.stubGlobal('fetch', fetched);
  return fetched;
}

it('with an answer that follows the schema should return it', async () => {
  answer(Response.json({ name: 'a' }));

  expect(await request(z.object({ name: z.string() }), '/api/x')).toEqual({ name: 'a' });
});

it('with an answer that breaks the schema should fail as unexpected', async () => {
  answer(Response.json({ name: 1 }));

  await expect(request(z.object({ name: z.string() }), '/api/x')).rejects.toMatchObject({
    code: 'unexpected',
  });
});

it('with a problem should pass on its code and request id', async () => {
  const problem = { type: 'about:blank', status: 404, code: 'not_found', requestId };
  answer(Response.json(problem, { status: 404 }));

  await expect(request(z.unknown(), '/api/x')).rejects.toEqual(
    new ApiError('not_found', requestId),
  );
});

it.each([
  ['no network', new TypeError('failed'), 'offline'],
  ['an entry without a server', new Response('<html>', { status: 503 }), 'unavailable'],
  ['a foreign error page', new Response('<html>', { status: 418 }), 'unexpected'],
])('with %s should fail with a code of its own', async (_case, response, code) => {
  answer(response);

  await expect(request(z.unknown(), '/api/x')).rejects.toMatchObject({ code });
});

it('WRK-11 AK2: with a note for a slide should send it even if the page closes', async () => {
  const fetched = answer(new Response(null, { status: 204 }));

  await saveNote('a', 'b', 'Say hello');

  expect(fetched.mock.lastCall?.[1]).toMatchObject({ method: 'PUT', keepalive: true });
});

it('BRD-01 AK5: with several pages should load all and report after each', async () => {
  const board = (id: string) => ({
    id,
    name: 'Board',
    place: {
      type: 'personal',
      owner: { id: requestId, name: 'Mira', color: 'ocean', label: null },
    },
    right: 'full',
    isVisit: false,
    exportRight: 'view',
    isFavorite: false,
    isUntouched: false,
    visitedAt: null,
    present: [],
  });
  const second = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';
  const fetched = answer(
    Response.json({ items: [board(requestId)], next: 'a&b' }),
    Response.json({ items: [board(second)], next: null }),
  );
  const sizes: number[] = [];

  const boards = await loadBoards((loaded) => sizes.push(loaded.length));

  expect(boards.map(({ id }) => id)).toEqual([requestId, second]);
  expect(sizes).toEqual([1, 2]);
  expect(fetched.mock.calls[1]?.[0]).toBe('/api/boards?cursor=a%26b');
});

it('ZUG-03 AK2: with a change should name the person the tab was loaded for', async () => {
  const fetched = answer(new Response(null, { status: 204 }));
  actFor({ person: { id: requestId } });

  await command('/api/x', { method: 'PUT', body: {} });

  expect(fetched.mock.calls[0]?.[1]?.headers).toEqual({
    'content-type': 'application/json',
    'x-zukumi-person': requestId,
  });
});

it('with nobody signed in should name no person', async () => {
  const fetched = answer(new Response(null, { status: 204 }));

  await command('/auth/demo', { method: 'POST' });

  expect(fetched.mock.calls[0]?.[1]?.headers).toEqual({});
});
