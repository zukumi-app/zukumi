import type { ShapeVariant } from '@zukumi/model';
import { commands, type CommandName } from '../commands';

/** The command that chooses a shape with a single key. Most shapes have none. */
export function shapeCommand(variant: ShapeVariant): CommandName | undefined {
  return commands.find(({ action }) => action.type === 'shape' && action.variant === variant)?.name;
}
