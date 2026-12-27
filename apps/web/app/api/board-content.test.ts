import { afterEach, expect, it, vi } from 'vitest';
import { forgetMemory } from '../session/tab-memory';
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

it('ZUG-03: with the person gone should know nothing of the board any more', async () => {
  const left = '33333333-6f0e-4a53-9f3b-0c5a7d1e2b90';
  const fetched = answer(withTag('"a"'), withTag('"a"'));
  await loadPreview(left);

  forgetMemory();
  await loadPreview(left);

  expect(headersOf(fetched, 1)).not.toHaveProperty('if-none-match');
});

it('ZUG-03: with an answer after the person has gone should not keep it', async () => {
  const left = '44444444-6f0e-4a53-9f3b-0c5a7d1e2b90';
  const late = Promise.withResolvers<Response>();
  const fetched = answer();
  fetched.mockReturnValueOnce(late.promise).mockResolvedValueOnce(withTag('"a"'));
  const loading = loadPreview(left);

  forgetMemory();
  late.resolve(withTag('"a"'));
  await loading;
  await loadPreview(left);

  expect(headersOf(fetched, 1)).not.toHaveProperty('if-none-match');
});

it('with a picture that has no version should ask for all of it again', async () => {
  const unknown = '22222222-6f0e-4a53-9f3b-0c5a7d1e2b90';
  const fetched = answer(Response.json({ objects: [] }), Response.json({ objects: [] }));
  await loadPreview(unknown);

  await loadPreview(unknown);

  expect(headersOf(fetched, 1)).not.toHaveProperty('if-none-match');
});
