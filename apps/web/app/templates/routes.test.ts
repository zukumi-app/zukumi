import type { OwnTemplate } from '@zukumi/model/service';
import { afterEach, expect, it, vi } from 'vitest';
import * as routes from './routes';
import { templateOf } from '../session/test-support';

const board = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const id = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';
const own = (name: string): OwnTemplate => ({
  ...{ id, name, audience: { type: 'personal' }, mayDelete: true, objects: [] },
});
const inserted = {
  ...{ objects: [id], area: { x: 0, y: 0, width: 10, height: 10 }, hasAgenda: false },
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

it('BRD-06 AK1: with the page in German should ask for the templates in German', async () => {
  const fetched = answer(Response.json({ templates: [] }));

  await expect(routes.loadTemplates('de')).resolves.toEqual([]);

  expect(fetched.mock.lastCall?.[0]).toBe('/api/template-offers?language=de');
});

it('BRD-06 AK1: with a template looked at should ask for its content alone', async () => {
  const fetched = answer(Response.json({ objects: [] }));

  await expect(routes.loadTemplateObjects(templateOf(), 'de')).resolves.toEqual([]);

  expect(fetched.mock.lastCall?.[0]).toBe('/api/template-offers/swot?language=de');
});

it('BRD-06 AK3: with more templates than fit on one page should bring all of them', async () => {
  const fetched = answer(
    Response.json({ items: [own('Plans')], next: 'a b' }),
    Response.json({ items: [own('Retro')], next: null }),
  );

  const templates = await routes.loadOwnTemplates();

  expect(templates.map(({ name }) => name)).toEqual(['Plans', 'Retro']);
  expect(fetched.mock.calls.map(([path]) => path)).toEqual([
    ...['/api/own-templates', '/api/own-templates?cursor=a+b'],
  ]);
});

it('BRD-06 AK3: with a template saved twice should carry the same key, so that there is only one', async () => {
  const wanted = { board, frame: null, name: 'Plans', audience: { type: 'personal' } } as const;
  const fetched = answer(Response.json(own('Plans')), Response.json(own('Plans')));
  await routes.saveTemplate(wanted, 'key-1');

  await routes.saveTemplate(wanted, 'key-1');

  for (const [path, init] of fetched.mock.calls) {
    expect(path).toBe('/api/own-templates');
    expect(init).toMatchObject({ method: 'POST', headers: { 'idempotency-key': 'key-1' } });
  }
});

it('BRD-06 AK3: with a template deleted should name exactly this one', async () => {
  const fetched = answer(new Response(null, { status: 204 }));

  await routes.deleteTemplate(id);

  const [path, init] = fetched.mock.lastCall ?? [];
  expect([path, init?.method]).toEqual([`/api/own-templates/${id}`, 'DELETE']);
});

it.each([
  ['built in', templateOf(), 'templates/swot'],
  ['saved from a board', own('Plans'), `own-templates/${id}`],
])('BRD-06 AK2: with a template %s should put it on the board', async (_case, template, path) => {
  const fetched = answer(Response.json(inserted));

  await expect(routes.insertTemplate(board, template, 'key-1')).resolves.toEqual(inserted);

  expect(fetched.mock.lastCall?.[0]).toBe(`/api/boards/${board}/${path}`);
  expect(fetched.mock.lastCall?.[1]).toMatchObject({ headers: { 'idempotency-key': 'key-1' } });
});
