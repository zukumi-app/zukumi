import { keysOf } from '@zukumi/model';
import type { Level, Preferences, ToolName } from '@zukumi/model/service';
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

export const presetNames: readonly PresetName[] = keysOf(presets);
