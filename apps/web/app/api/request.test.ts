import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { saveNote } from '../presentation/presenter-notes';
import { loadBoards, loadPersons } from './routes';
import { actFor, ApiError, command, request, requestLarge } from './request';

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
  ['an answer that takes too long', new DOMException('late', 'TimeoutError'), 'timed_out'],
  ['an entry without a server', new Response('<html>', { status: 503 }), 'unavailable'],
  ['a foreign error page', new Response('<html>', { status: 418 }), 'unexpected'],
])('with %s should fail with a code of its own', async (_case, response, code) => {
  answer(response);

  await expect(request(z.unknown(), '/api/x')).rejects.toMatchObject({ code });
});

it('with an answer that stops halfway until the time is over should not call it a broken answer', async () => {
  const halfway = Response.json({});
  vi.spyOn(halfway, 'json').mockRejectedValue(new DOMException('late', 'TimeoutError'));
  answer(halfway);

  await expect(request(z.unknown(), '/api/x')).rejects.toMatchObject({ code: 'timed_out' });
});

it('WRK-11 AK2: with a note for a slide should send it even if the page closes', async () => {
  const fetched = answer(new Response(null, { status: 204 }));

  await saveNote('a', 'b', 'Say hello');

  expect(fetched.mock.lastCall?.[1]).toMatchObject({ method: 'PUT', keepalive: true });
});

it('with several pages of people should load all of them', async () => {
  const person = (id: string): object => ({ id, name: 'Mira', color: 'ocean', label: null });
  const second = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';
  const fetched = answer(
    Response.json({ items: [person(requestId)], next: 'a&b' }),
    Response.json({ items: [person(second)], next: null }),
  );

  const persons = await loadPersons();

  expect(persons.map(({ id }) => id)).toEqual([requestId, second]);
  expect(fetched.mock.calls[1]?.[0]).toBe('/api/accounts?cursor=a%26b');
});

it('BRD-01 AK5: with a page of boards asked for should name place, choice and position', async () => {
  const fetched = answer(Response.json({ items: [], next: 'c' }));

  const page = await loadBoards({ team: requestId, show: 'favorites', sort: 'name' }, 'a&b');

  expect(page).toEqual({ items: [], next: 'c' });
  expect(fetched.mock.calls[0]?.[0]).toBe(
    `/api/boards?team=${requestId}&show=favorites&sort=name&cursor=a%26b`,
  );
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

/** Arrives in parts, and breaks off like the one of a browser when nobody wants it any more. */
function arriving() {
  let part: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>> | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((_path, options) => {
      const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
        start: (controller) => {
          part = controller;
          options?.signal?.addEventListener('abort', () => {
            controller.error(options.signal?.reason);
          });
        },
      });
      return Promise.resolve(new Response(body));
    }),
  );
  return {
    send: (text: string) => part?.enqueue(new TextEncoder().encode(text)),
    end: () => part?.close(),
  };
}
const load = (left = new AbortController().signal) =>
  requestLarge(z.array(z.number()), '/api/x', left);

describe('a large answer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    return () => {
      vi.useRealTimers();
    };
  });

  it('BRD-05: with parts that keep arriving for longer than the usual limit should wait for all', async () => {
    const answered = arriving();
    const loading = load();

    for (const text of ['[1', ',2', ',3]']) {
      await vi.advanceTimersByTimeAsync(10_000);
      answered.send(text);
    }
    answered.end();

    expect(await loading).toEqual([1, 2, 3]);
  });

  it('BRD-05: with nothing arriving any more should say that it took too long', async () => {
    const answered = arriving();
    const failure = expect(load()).rejects.toMatchObject({ code: 'timed_out' });
    answered.send('[1');

    await vi.advanceTimersByTimeAsync(16_000);

    await failure;
  });

  it('with nobody waiting any more should end at once', async () => {
    arriving();
    const leaving = new AbortController();
    const failure = expect(load(leaving.signal)).rejects.toMatchObject({ code: 'offline' });

    leaving.abort();

    await failure;
  });
});
