import { expect, it } from 'vitest';
import type { CleaningResult } from './image-cleaner.ts';
import { readAnswer, writeAnswer } from './picture-answer.ts';

const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(20)]);
const picture = { type: 'image/png', width: 2, height: 1, bytes: png } as const;

it.each<CleaningResult>([
  { ok: true, image: picture },
  { ok: false, code: 'invalid_image' },
])('with an answer written should read the same', (result) => {
  expect(readAnswer(writeAnswer(result))).toEqual(result);
});

it.each([
  ['nothing', Buffer.alloc(0)],
  ['no line of JSON', Buffer.from('<html>\n')],
  ['a page instead of the picture', answerWith({}, Buffer.from('<!doctype html>'))],
  ['another type than the picture has', answerWith({ type: 'image/jpeg' }, png)],
  ['a type nobody expects', answerWith({ type: 'image/svg+xml' }, png)],
  ['an impossible size', answerWith({ width: 1_000_000 }, png)],
])('B9: with %s should not believe it', (_case, answer) => {
  expect(() => readAnswer(answer)).toThrow();
});

function answerWith(changes: Readonly<Record<string, unknown>>, bytes: Buffer): Buffer {
  const about = { ok: true, type: 'image/png', width: 2, height: 1, ...changes };
  return Buffer.concat([Buffer.from(`${JSON.stringify(about)}\n`), bytes]);
}
