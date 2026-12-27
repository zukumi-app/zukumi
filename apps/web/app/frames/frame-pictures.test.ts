import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import type { Frame } from './frame-order';
import { FramePictures } from './frame-pictures';

const frame = boardObject('frame', { x: 100, y: 50, width: 800, height: 450 }) as Frame;
const note = boardObject('note', { parent: frame.id });

it('OBJ-05 AK2: with a frame should show exactly its part of the board', () => {
  const picture = new FramePictures().of(frame, [note]);

  expect(picture.viewBox).toBe('100 50 800 450');
  expect(picture.items.map(({ kind }) => kind)).toEqual(['frame', 'note']);
});

it('OBJ-05 AK2: with a change elsewhere should keep the picture', () => {
  const pictures = new FramePictures();

  expect(pictures.of(frame, [note])).toBe(pictures.of(frame, [note]));
});

it('OBJ-05 AK2: with something in the frame changed should draw it again', () => {
  const pictures = new FramePictures();
  const before = pictures.of(frame, [note]);

  expect(pictures.of(frame, [{ ...note }])).not.toBe(before);
});
