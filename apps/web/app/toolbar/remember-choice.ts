import type { ShapeVariant } from '@zukumi/model';
import type { Preferences, PreferencesPatch } from '@zukumi/model/service';
import { withRecent } from '../shapes/recent-shapes';

type ToolDefaults = Preferences['toolDefaults'];
type RememberedTool = 'shape' | 'connector' | 'frame';

export interface ToolMemory {
  readonly toolDefaults: ToolDefaults;
  readonly recentShapes: readonly ShapeVariant[];
}

/** The look a person has given to objects of a kind. */
export type ToolChoice = {
  [Tool in RememberedTool]: { readonly tool: Tool; readonly look: Partial<ToolDefaults[Tool]> };
}[RememberedTool];

/** What to save so that the next object looks like the last one. `null` if nothing changes. */
export function rememberChoice(
  { toolDefaults, recentShapes }: ToolMemory,
  { tool, look }: ToolChoice,
): PreferencesPatch | null {
  const before: Readonly<Record<string, unknown>> = toolDefaults[tool];
  const isKnown = Object.entries(look).every(([name, value]) => before[name] === value);
  const variant = 'variant' in look ? look.variant : undefined;
  const recent = variant === undefined ? [...recentShapes] : withRecent(recentShapes, variant);
  if (isKnown && recent.join() === recentShapes.join()) return null;
  return {
    toolDefaults: { ...toolDefaults, [tool]: { ...before, ...look } },
    recentShapes: recent,
  };
}
