import { gap, type Block } from './block.ts';

const field = { width: 280, height: 210 };
const between = 12;
const across = 4;
const down = 2;
const head = 60;

/** Paper with eight empty fields to draw in, one sheet for each title. */
export function sheets(perRow: number, ...titles: readonly string[]): Block {
  const sheet = {
    width: across * (field.width + between) - between,
    height: head + down * (field.height + between) - between,
  };
  const apart = 3 * gap;
  const rows = Math.ceil(titles.length / perRow);
  return {
    size: {
      width: perRow * (sheet.width + apart) - apart,
      height: rows * (sheet.height + apart) - apart,
    },
    draw({ layout, place, frame }) {
      titles.forEach((title, number) => {
        const x = place.x + (number % perRow) * (sheet.width + apart);
        const y = place.y + Math.floor(number / perRow) * (sheet.height + apart);
        layout.words(title, { x, y, width: sheet.width }, { fontSize: 36, isBold: true }, frame);
        for (let index = 0; index < across * down; index += 1) {
          const left = x + (index % across) * (field.width + between);
          const top = y + head + Math.floor(index / across) * (field.height + between);
          layout.scenery({ x: left, y: top, ...field }, { fill: 'white', stroke: 'grey' }, frame);
        }
      });
    },
  };
}
