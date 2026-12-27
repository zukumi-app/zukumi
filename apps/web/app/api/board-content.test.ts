import { afterEach, expect, it, vi } from 'vitest';
import { loadPreview } from './board-content';

afterEach(() => {
  vi.unstubAllGlobals();
});

function answer(...responses: Response[]) {
  const fetched = vi.fn<typeof fetch>();
  for (const response of responses) fetched.mockResolvedValueOnce(response);
  vi.stubGlobal('fetch', fetched);
  return fetched;
}

const withTag = (tag: string) => Response.json({ objects: [] }, { headers: { etag: tag } });
const headersOf = (fetched: ReturnType<typeof answer>, call: number) =>
  fetched.mock.calls[call]?.[1]?.headers;

it('BRD-01 AK2: with an unchanged picture should show the one it already has', async () => {
  const known = '11111111-6f0e-4a53-9f3b-0c5a7d1e2b90';
  const fetched = answer(withTag('"a"'), new Response(null, { status: 304 }));
  const first = await loadPreview(known);

  const second = await loadPreview(known);

  expect(headersOf(fetched, 1)).toMatchObject({ 'if-none-match': '"a"' });
  expect(second).toBe(first);
});

it('with a picture that has no version should ask for all of it again', async () => {
  const unknown = '22222222-6f0e-4a53-9f3b-0c5a7d1e2b90';
  const fetched = answer(Response.json({ objects: [] }), Response.json({ objects: [] }));
  await loadPreview(unknown);

  await loadPreview(unknown);

  expect(headersOf(fetched, 1)).not.toHaveProperty('if-none-match');
});
