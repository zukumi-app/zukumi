import type { Paragraph, RichText } from '@zukumi/model';
import { expect, it, onTestFinished, vi } from 'vitest';
import * as Y from 'yjs';
import { sentText } from './fresh-text.ts';

const note = '7b0c4b1e-5a53-4d0c-9d59-3f5b6c1f2a10';

function documentOf(...content: Paragraph[]): RichText {
  return { type: 'doc', content };
}

/** Single characters, each looking different from the one before. */
function patchwork(pieces: number): RichText {
  const content = Array.from({ length: pieces }, (_, index) => ({
    ...{ type: 'text' as const, text: 'a' },
    ...(index % 2 === 0 && { marks: [{ type: 'bold' as const }] }),
  }));
  return documentOf({ type: 'paragraph', content });
}

const plain = (text: string): RichText =>
  documentOf({ type: 'paragraph', content: [{ type: 'text', text }] });

it.each([
  ['more characters', plain('a'.repeat(12_001))],
  [
    'more line breaks',
    documentOf(...Array.from({ length: 12_002 }, () => ({ type: 'paragraph' as const }))),
  ],
  ['more changes of the look', patchwork(2_501)],
])('with %s than allowed should refuse the text without building it', (_case, content) => {
  const building = vi.spyOn(Y.Doc.prototype, 'transact');
  onTestFinished(() => {
    building.mockRestore();
  });

  const text = sentText(note, content);

  expect(text).toEqual({ ok: false, reason: 'limit_reached' });
  expect(building).not.toHaveBeenCalled();
});

it('with more formatting than a text may hold should refuse it after building it', () => {
  const marks = (['bold', 'italic', 'underline', 'strike'] as const).map((type) => ({ type }));
  const content = Array.from({ length: 2_000 }, (_, index) => ({
    ...{ type: 'text' as const, text: 'words' },
    marks: marks.slice(0, 1 + (index % 4)),
  }));

  const text = sentText(note, documentOf({ type: 'paragraph', content }));

  expect(text).toEqual({ ok: false, reason: 'limit_reached' });
});

it('with a character the database cannot store should call the text invalid', () => {
  const text = sentText(note, plain('a\u0000b'));

  expect(text).toEqual({ ok: false, reason: 'invalid' });
});

it.each([
  ['the most characters', plain('a'.repeat(12_000))],
  [
    'thousands of empty lines',
    documentOf(...Array.from({ length: 9_000 }, () => ({ type: 'paragraph' as const }))),
  ],
  ['thousands of changes of the look', patchwork(2_200)],
])('with %s should build the text as it was given', (_case, content) => {
  const text = sentText(note, content);

  expect(text).toMatchObject({ ok: true, field: { content } });
});
