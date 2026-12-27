import type { BoardDetails, Template } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { createBoard } from '../api/routes';
import { insertTemplate } from './routes';
import { TemplateAttempt } from './template-attempt';

vi.mock('../api/routes');
vi.mock('./routes');

const template = { key: 'decision', name: 'Prepare a decision' } as Template;
let attempt: TemplateAttempt;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createBoard).mockResolvedValue({ id: 'board' } as BoardDetails);
  let count = 0;
  attempt = new TemplateAttempt(() => `key-${String((count += 1))}`);
});

it('BRD-06: with a template for a new board should name the board after it and fill it', async () => {
  const board = await attempt.createBoard(template, 'en');

  expect(board).toBe('board');
  expect(createBoard).toHaveBeenCalledExactlyOnceWith(
    { name: 'Prepare a decision', language: 'en' },
    'key-1',
  );
  expect(insertTemplate).toHaveBeenCalledExactlyOnceWith('board', template, 'key-2');
});

it('BRD-06: with two dialogs opened should make two boards, not the same one again', async () => {
  await new TemplateAttempt().createBoard(template, 'en');

  await new TemplateAttempt().createBoard(template, 'en');

  const keys = vi.mocked(createBoard).mock.calls.map(([, key]) => key);
  expect(new Set(keys).size).toBe(2);
});

it('BRD-06: with a second attempt after a failure should ask for the same board again', async () => {
  vi.mocked(insertTemplate).mockRejectedValueOnce(new Error('offline'));
  await attempt.createBoard(template, 'en').catch(() => undefined);

  await attempt.createBoard(template, 'en');

  const keys = vi.mocked(createBoard).mock.calls.map(([, key]) => key);
  expect(keys).toEqual(['key-1', 'key-1']);
  expect(vi.mocked(insertTemplate).mock.lastCall).toEqual(['board', template, 'key-2']);
});
