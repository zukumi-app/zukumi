import { contains, grow } from '../geometry.ts';
import type { KindView } from './kind-view.ts';
import { noText } from './no-text.ts';

export const imageView: KindView<'image'> = {
  textBox: noText,

  draw: ({ props: { media, crop, width, height } }) => [
    { type: 'image', media, crop, width, height },
  ],

  hit({ props: { width, height } }, point, tolerance) {
    const rect = { x: 0, y: 0, width, height };
    return contains(grow(rect, tolerance), point) ? { type: 'body' } : null;
  },

  opacity: () => 1,
};
