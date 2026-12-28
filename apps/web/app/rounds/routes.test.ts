import type { HiddenNoteDraft } from '@zukumi/model/service';
import { afterEach, expect, it, vi } from 'vitest';
import { answerRequests } from '../workshop/test-support';
import { addLateNote } from './routes';

const board = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const id = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';
const draft: HiddenNoteDraft = {
  round: '5a1d9c7e-2b64-4f0a-8c3d-7e6f5a4b3c21',
  id: '0b9b4c36-1a0f-4f0e-8e0b-5a8d1f4c2e77',
  version: 2,
  place: { x: 0, y: 0 },
  look: { format: 'normal', scale: 1, color: 'straw' },
  content: { type: 'doc', content: [{ type: 'paragraph' }] },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

function refuse(status: number, code: string): void {
  const problem = { type: 'about:blank', status, code, requestId: id };
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json(problem, { status })));
}

it('with a late note should send it under the given id and without its round', async () => {
  const asked = answerRequests(null);

  const outcome = await addLateNote(board, id, draft);

  const { place, look, content } = draft;
  expect(asked()).toMatchObject([
    {
      method: 'POST',
      path: `/api/boards/${board}/rounds/${draft.round}/late`,
      body: { id, place, look, content },
    },
  ]);
  expect(outcome).toBe('added');
});

it('with the time for late notes over should say so instead of failing', async () => {
  refuse(409, 'round_over');

  expect(await addLateNote(board, id, draft)).toBe('too_late');
});

it('with another refusal should fail, so that the note stays', async () => {
  refuse(403, 'forbidden');

  await expect(addLateNote(board, id, draft)).rejects.toMatchObject({ code: 'forbidden' });
});
