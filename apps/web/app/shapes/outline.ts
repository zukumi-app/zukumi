import { shapePath, shapeSize, type Rect, type ShapeVariant } from '@zukumi/model';

/** Side of the square the icons are drawn in, and the space around the shape. */
const side = 20;
const margin = 2;

/** Outline of a shape as an SVG path. */
export function outlineIn(variant: ShapeVariant, { x, y, width, height }: Rect): string {
  return shapePath(variant, width, height)
    .map(([letter, ...numbers]) => {
      const places = numbers.map((value, index) => value + (index % 2 === 0 ? x : y));
      return letter + places.map((place) => place.toFixed(2)).join(' ');
    })
    .join('');
}

/** The same in the usual proportions of the shape, for the square of an icon. */
export function iconOutline(variant: ShapeVariant): string {
  const share = (side - 2 * margin) / Math.max(shapeSize.width, shapeSize.height);
  const [width, height] = [shapeSize.width * share, shapeSize.height * share];
  return outlineIn(variant, { x: (side - width) / 2, y: (side - height) / 2, width, height });
}
