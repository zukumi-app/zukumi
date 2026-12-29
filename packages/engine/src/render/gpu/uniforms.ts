import { recordOf } from '@zukumi/model';
import { gridOf } from '../grid.ts';
import { markerShine } from '../marker-look.ts';
import type { Palette, Rgba } from '../palette.ts';
import { paperLook } from '../paper-look.ts';
import type { Paper, Pass } from '../surface.ts';
import type { PixelView } from '../text-atlas.ts';

/** What all rectangles of a picture share. Always four numbers, so that no gaps arise in between. */
const pictureFields = [
  // Width, height, scale and pixel ratio.
  'view',
  'shadowNear',
  'shadowFar',
  'paperEdge',
  // Darkest, lightest, bend, and 1 if paper is raised.
  'paperLight',
  // Reach, softness, strength, and how far a corner moves up.
  'paperShadow',
  // Offset, distance of the finer dots, and how strong they are.
  'grid',
  'gridDot',
  'ground',
  // How strong markers shine.
  'marker',
] as const;

export const PICTURE_BYTES = pictureFields.length * 16;
/** Every layer begins at a multiple of what each graphics card can address. */
export const LAYER_STEP = 256;
export const LAYER_BYTES = 16;

/** Declares the same for the shaders. */
export const uniformStructs = `
struct Scene {
${pictureFields.map((name) => `  ${name}: vec4f,`).join('\n')}
}

struct Layer {
  offset: vec2f,
  lift: f32,
}
`;

export function pictureUniforms(
  view: PixelView,
  palette: Palette,
  paper: Paper,
): Float32Array<ArrayBuffer> {
  const { spacing, finerDots, offset } = gridOf(view);
  const { darkest, lightest, bend, rise, ...shadow } = paperLook;
  const values: Record<(typeof pictureFields)[number], Rgba> = {
    ...recordOf(['shadowNear', 'shadowFar', 'paperEdge'], (name) => premultiplied(palette[name])),
    view: [view.width, view.height, view.scale, view.pixelRatio],
    paperLight: [darkest, lightest, bend, paper === 'raised' ? 1 : 0],
    paperShadow: [shadow.shadowReach, shadow.shadowSoftness, shadow.shadowStrength, rise],
    grid: [offset.x, offset.y, spacing, finerDots],
    gridDot: palette.gridDot,
    ground: palette.ground,
    marker: [markerShine[palette.theme], 0, 0, 0],
  };
  return new Float32Array(pictureFields.flatMap((name) => values[name]));
}

/** The numbers of each layer, one step apart. */
export function layerUniforms(passes: readonly Pass[]): Float32Array<ArrayBuffer> {
  const step = LAYER_STEP / Float32Array.BYTES_PER_ELEMENT;
  const numbers = new Float32Array(passes.length * step);
  passes.forEach(({ offset, lift }, index) => {
    numbers.set([offset.x, offset.y, lift], index * step);
  });
  return numbers;
}

function premultiplied([red, green, blue, alpha]: Rgba): Rgba {
  return [red * alpha, green * alpha, blue * alpha, alpha];
}
