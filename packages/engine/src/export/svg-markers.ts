import type { Matrix } from '../geometry.ts';
import type { DrawGroup, DrawItem, RibbonItem } from '../kinds/draw-item.ts';
import { pathData } from '../kinds/paths.ts';
import { markerShine, toneOnPaper } from '../render/marker-look.ts';
import { type Palette, parseColor } from '../render/palette.ts';
import { outlineOf } from '../strokes/outline.ts';
import type { Ground } from './grounds.ts';
import { lit } from './look.ts';
import { element, hexOf, type Paint, transformOf } from './svg-element.ts';

export function isMarkerLine(item: DrawItem): item is RibbonItem {
  return item.type === 'ribbon' && item.isMarker;
}

interface Below {
  readonly palette: Palette;
  readonly paint: Paint;
  readonly below: readonly Ground[];
}

/** One element for bright ground and one for all other, if there are both. */
export function markerElements(
  { points, color }: RibbonItem,
  { object, matrix }: DrawGroup,
  { palette, paint, below }: Below,
): string[] {
  const d = pathData(outlineOf(points));
  const shine = markerShine[palette.theme];
  const darkened = element('path', { d, ...paint('fill', toneOnPaper(color)) });
  if (shine === 0) return [blended('darken', matrix, [darkened])];
  const shining = element('path', { d, fill: hexOf(lit(parseColor(palette.css(color)), shine)) });
  if (below.every(({ isBright }) => isBright === false)) {
    return [blended('lighten', matrix, [shining])];
  }
  const [bright, other] = [`bright-${object}`, `dark-${object}`];
  return [
    blended('darken', matrix, [
      maskElement(bright, below, true, ''),
      element('g', { mask: `url(#${bright})` }, [darkened]),
    ]),
    blended('lighten', matrix, [
      maskElement(other, below, false, element('path', { d, fill: 'white' })),
      element('g', { mask: `url(#${other})` }, [shining]),
    ]),
  ];
}

/** Outside of every other group, because Firefox blends only with what is in the same one. */
function blended(mode: 'darken' | 'lighten', matrix: Matrix, content: readonly string[]): string {
  return element('g', { transform: transformOf(matrix), style: `mix-blend-mode:${mode}` }, content);
}

/** Lets through only what lies on bright ground, or only the rest. */
function maskElement(
  id: string,
  grounds: readonly Ground[],
  isBright: boolean,
  below: string,
): string {
  return element('mask', { id }, [
    below,
    ...grounds.map((ground) =>
      element('path', {
        d: pathData(ground.path),
        transform: transformOf(ground.matrix),
        fill: ground.isBright === null || ground.isBright === isBright ? 'white' : 'black',
      }),
    ),
  ]);
}
