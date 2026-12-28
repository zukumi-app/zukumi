import type { Level } from '@zukumi/model/service';
import { isWithin } from '../settings/level';
import { commands, type Command } from '.';
import { isAvailable, type CommandContext, type MenuPart } from './command';

export type Submenu = 'edit' | 'assign' | 'follow' | 'connector' | 'arrange' | 'more';

export interface MenuGroup {
  readonly submenu: Submenu;
  /** Separated by lines. */
  readonly parts: readonly (readonly Command[])[];
}

export type MenuEntry = Command | MenuGroup;

type Outline = readonly (MenuPart | { submenu: Submenu; parts: readonly MenuPart[] })[];

/** What people need often stands in the menu itself, everything else one step further. */
const outline: readonly Outline[] = [
  ['group', 'first', { submenu: 'edit', parts: ['clipboard', 'style'] }],
  [
    'connect',
    { submenu: 'assign', parts: ['assign'] },
    { submenu: 'follow', parts: ['follow'] },
    { submenu: 'connector', parts: ['connector'] },
  ],
  [{ submenu: 'arrange', parts: ['layer', 'arrange'] }, 'place'],
  ['choose', { submenu: 'more', parts: ['more'] }],
  ['board'],
  ['remove'],
];

const hasContent = ({ length }: { readonly length: number }) => length > 0;

/** Sections of the menu for the selection, or for the board if nothing is selected. */
export function objectMenu(context: CommandContext, level: Level): MenuEntry[][] {
  const offered = commands.filter(
    (command) =>
      command.menu !== undefined &&
      // It would only push the commands for an object out of sight.
      !(command.menu === 'board' && context.hasSelection) &&
      isAvailable(command, context),
  );
  const isUsual = (command: Command) => isWithin(command.level, level);
  // Beside the command to join a group, the one to take it apart would make the menu too long.
  const partOf = ({ name, menu }: Command): Command['menu'] =>
    name === 'ungroup' && context.offered.has('group') ? 'arrange' : menu;
  const commandsIn = (part: MenuPart): Command[] =>
    offered.filter((command) => partOf(command) === part && isUsual(command));
  const further = offered.filter((command) => !isUsual(command));

  return outline
    .map((section) =>
      section.flatMap((entry): MenuEntry[] => {
        if (typeof entry === 'string') return commandsIn(entry);
        const parts = [
          ...entry.parts.map(commandsIn),
          ...(entry.submenu === 'more' ? [further] : []),
        ].filter(hasContent);
        const [only, ...others] = parts.flat();
        if (only === undefined) return [];
        // Nobody should open a menu for a single command. A higher level stays announced as "More".
        return others.length === 0 && isUsual(only) ? [only] : [{ submenu: entry.submenu, parts }];
      }),
    )
    .filter(hasContent);
}
