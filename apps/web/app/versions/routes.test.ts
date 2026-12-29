import type { BoardVersion } from '@zukumi/model/service';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import * as routes from './routes';

const board = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const id = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';
const at = '2026-12-24T10:00:00.000Z';
const version: BoardVersion = { id, kind: 'named', name: 'Milestone', at, by: null };

afterEach(() => {
  vi.unstubAllGlobals();
});

function answer(response: Response) {
  const fetched = vi.fn<typeof fetch>().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetched);
  return () => {
    const [path, { method = 'GET', body } = {}] = fetched.mock.lastCall ?? [];
    return { path, method, body: typeof body === 'string' ? (JSON.parse(body) as unknown) : null };
  };
}

it.each([
  ['the first page', null, ''],
  ['a further page', 'a/b+c', '?cursor=a%2Fb%2Bc'],
])('SVE-03 AK1: with %s of versions should ask for exactly that', async (_case, cursor, query) => {
  const asked = answer(Response.json({ items: [version], next: null }));

  const page = await routes.loadVersions(board, cursor);

  expect(page.items).toEqual([version]);
  expect(asked().path).toBe(`/api/boards/${board}/versions${query}`);
});

it('SVE-03 AK1: with a version saved without a name should keep it for some time only', async () => {
  const unnamed: BoardVersion = { ...version, kind: 'automatic', name: null };
  const asked = answer(Response.json(unnamed));

  await expect(routes.saveVersion(board, null)).resolves.toEqual(unnamed);

  expect(asked()).toMatchObject({ method: 'POST', body: { name: null } });
});

it('SVE-03 AK1: with another name for a version should change only the name', async () => {
  const asked = answer(Response.json(version));

  const named = await routes.nameVersion(board, id, 'Milestone');

  expect(named).toEqual(version);
  expect(asked()).toEqual({
    path: `/api/boards/${board}/versions/${id}`,
    ...{ method: 'PATCH', body: { name: 'Milestone' } },
  });
});

it.each([
  ['something has changed since', id],
  ['the board is the same already', null],
])(
  'SVE-03 AK2: with a version restored while %s should tell the way back',
  async (_case, before) => {
    const asked = answer(Response.json({ before, seq: 12 }));

    await expect(routes.restoreVersion(board, id, 11)).resolves.toEqual({ before, seq: 12 });

    expect(asked()).toMatchObject({ method: 'POST', body: { ifUnchangedSince: 11 } });
  },
);

it('SVE-03 AK2: with a version that is gone should say so', async () => {
  answer(Response.json({ code: 'not_found', requestId: 'r' }, { status: 404 }));

  await expect(routes.loadVersion(board, id)).rejects.toThrow(ApiError);
});

it('SVE-03: with a version removed should delete exactly this one', async () => {
  const asked = answer(new Response(null, { status: 204 }));

  await routes.removeVersion(board, id);

  expect(asked()).toMatchObject({ path: `/api/boards/${board}/versions/${id}`, method: 'DELETE' });
});

it('SVE-04 AK1: with deleted objects should also say how long they are kept', async () => {
  answer(Response.json({ items: [], next: null, keptDays: 7 }));

  await expect(routes.loadDeleted(board, null)).resolves.toMatchObject({ keptDays: 7 });
});

it('SVE-04 AK4: with a step erased for good should name only this step', async () => {
  const asked = answer(new Response(null, { status: 202 }));

  await routes.eraseDeleted(board, { seq: 12, at, ids: [id], fingerprint: 'seen', objects: [] });

  expect(asked()).toMatchObject({
    method: 'POST',
    body: { steps: [12], fingerprints: ['seen'] },
  });
});

it('SVE-08 AK1: with the history of the board should give its events', async () => {
  const event = { id, at, person: null, by: null, happening: { kind: 'trashed' } };
  const asked = answer(Response.json({ items: [event], next: 'more' }));

  const page = await routes.loadEvents(board, 'before');

  expect(page).toMatchObject({ items: [{ happening: { kind: 'trashed' } }], next: 'more' });
  expect(asked().path).toBe(`/api/boards/${board}/events?cursor=before`);
});
