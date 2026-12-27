import type { Level, Preferences, ToolName } from '@zukumi/model';
import { commands, type Command, type CommandName } from '../commands';
import type { BoardAction } from '../commands/command';
import { isWithin } from '../settings/level';

type ToolAction = Extract<BoardAction, { type: 'tool' }>;
export type ToolCommand = Command & { readonly action: ToolAction };

const isTool = (command: Command): command is ToolCommand => command.action.type === 'tool';
export const toolCommands = commands.filter(isTool);

/** The tools of the level, or those a person has chosen. The way back to selecting always stays. */
export function toolsFor(level: Level, chosen: readonly string[] | null): readonly ToolCommand[] {
  if (chosen === null) return toolCommands.filter((tool) => isWithin(tool.level, level));
  const names = chosen.includes('select') ? chosen : ['select', ...chosen];
  return names.flatMap((name) => toolCommands.find((tool) => tool.name === name) ?? []);
}

/** What a phase of a workshop provides. */
export function toolsOfPhase(tools: readonly ToolName[]): readonly ToolCommand[] {
  return toolCommands.filter(
    ({ action }) => action.tool === 'select' || tools.some((tool) => tool === action.tool),
  );
}

/** Whether names stand below the tools. */
export function hasToolNames(labels: Preferences['toolbarLabels'], level: Level): boolean {
  return labels === 'always' || (labels === 'by_level' && level === 'simple');
}

export type PresetName = 'write' | 'draw' | 'facilitate' | 'present';

/** What fits a kind of work. A person can save further ones. */
export const presets: Readonly<Record<PresetName, readonly CommandName[]>> = {
  write: ['select', 'note', 'text', 'frame'],
  draw: ['select', 'shape', 'connector', 'text', 'frame', 'hand'],
  facilitate: ['select', 'hand', 'note', 'frame', 'shape'],
  present: ['select', 'hand', 'text', 'laser'],
};
export const presetNames = Object.keys(presets) as readonly PresetName[];

export const isSameChoice = (first: readonly string[], second: readonly string[]) =>
  first.join() === second.join();

/** Moves a tool by one place. */
export function moved(tools: readonly string[], name: string, by: 1 | -1): string[] {
  const index = tools.indexOf(name);
  const target = index + by;
  if (index < 0 || target < 0 || target >= tools.length) return [...tools];
  return tools.toSpliced(index, 1).toSpliced(target, 0, name);
}
