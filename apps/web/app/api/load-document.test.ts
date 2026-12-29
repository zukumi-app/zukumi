import { Turns } from '@zukumi/engine/turns';
import { boardDocumentSchema } from '@zukumi/model';
import { afterEach, expect, it, vi } from 'vitest';
import { boardObject } from '../board/test-support';
import { loadDocument } from './board-content';

const board = '00000000-0000-4000-8000-0000000000b0';
const epoch = '00000000-0000-4000-8000-0000000000e0';
/** Nobody leaves the page meanwhile. */
const stays = new AbortController().signal;

function answerWith(content: unknown): void {
  const headers = { 'x-request-id': 'request-1' };
  vi.stubGlobal('fetch', async () => Promise.resolve(Response.json(content, { headers })));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('Q-05: with a large board should check it in turns and keep every object as it is', async () => {
  const objects = Array.from({ length: 40 }, (_, x) => boardObject('note', { x }));
  const content = { epoch, seq: 7, objects };
  answerWith(content);
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => {
    now += 1;
    return now;
  });
  const pass = vi.spyOn(Turns.prototype, 'pass');

  const document = await loadDocument(board, stays);

  expect(document).toEqual(boardDocumentSchema.parse(content));
  expect(pass.mock.calls.length).toBeGreaterThan(1);
});

it('with an object that is not valid should load the others and name it', async () => {
  const good = boardObject('note');
  const damaged = { ...boardObject('note'), props: { x: 'left' } };
  answerWith({ epoch, seq: 7, objects: [damaged, good] });

  const document = await loadDocument(board, stays);

  expect(document).toEqual({ epoch, seq: 7, objects: [good], unreadable: [damaged.id] });
});

it('with no board at all should refuse the answer and name the request', async () => {
  answerWith({ objects: null });

  await expect(loadDocument(board, stays)).rejects.toMatchObject({
    code: 'unexpected',
    requestId: 'request-1',
  });
});
