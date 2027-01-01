import type { ShapeProps } from '@zukumi/model';
import type { IconName } from './icons';

/** Every style of a line, drawn as it looks. */
export const lineStyleIcons = {
  solid: 'lineSolid',
  dashed: 'lineDashed',
  dash_dotted: 'lineDashDotted',
  dotted: 'lineDotted',
  zigzag: 'lineZigzag',
  double: 'lineDouble',
} as const satisfies Readonly<Record<ShapeProps['strokeStyle'], IconName>>;
