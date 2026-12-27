import { emojiOf } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import type { KindView } from './kind-view.ts';
import { noText } from './no-text.ts';

export const stickerView: KindView<'sticker'> = {
  textBox: noText,

  draw: ({ props: { emoji, size } }) => [{ type: 'emoji', emoji: emojiOf(emoji), size }],

  hit({ props: { size } }, point, tolerance) {
    const rect = { x: 0, y: 0, width: size, height: size };
    return contains(grow(rect, tolerance), point) ? { type: 'body' } : null;
  },

  opacity: () => 1,
};
