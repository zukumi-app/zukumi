import { expect, it } from 'vitest';
import { pictureTypeOf } from './picture-signature';

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(
    parts.flatMap((part) =>
      typeof part === 'string' ? Array.from(part, (character) => character.charCodeAt(0)) : part,
    ),
  );

it.each([
  ['png', bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a])],
  ['jpeg', bytes([0xff, 0xd8, 0xff, 0xe0])],
  ['gif', bytes('GIF89a')],
  ['webp', bytes('RIFF', [1, 2, 3, 4], 'WEBPVP8 ')],
  ['avif', bytes([0, 0, 0, 24], 'ftypavif', [0, 0, 0, 0], 'mif1miaf')],
  ['heic', bytes([0, 0, 0, 24], 'ftypheic', [0, 0, 0, 0], 'mif1heic')],
  ['svg', bytes('<svg xmlns="http://www.w3.org/2000/svg">')],
  ['svg', bytes('<?xml version="1.0"?>\n<!-- drawn -->\n<svg width="4">')],
])('OBJ-07 AK5: with the beginning of a %s file should recognise it', (type, head) => {
  expect(pictureTypeOf(head)).toBe(type);
});

it('OBJ-07 AK6: with the general brand first should still tell AVIF from HEIC', () => {
  const head = bytes([0, 0, 0, 24], 'ftypmif1', [0, 0, 0, 0], 'mif1avif');

  expect(pictureTypeOf(head)).toBe('avif');
});

it.each([
  ['a video in the same container', bytes([0, 0, 0, 20], 'ftypisom', [0, 0, 0, 0], 'mp42')],
  ['a web page', bytes('<html><svg></svg></html>')],
  ['plain text', bytes('hello')],
  ['nothing', bytes()],
])('OBJ-07 AK5: with %s should recognise no picture', (_case, head) => {
  expect(pictureTypeOf(head)).toBeNull();
});
