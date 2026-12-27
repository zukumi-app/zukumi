import type { Command } from '@zukumi/engine';
import type { HidingAction } from '../withheld/offered-hiding';
import type { ConvertAction } from './convert';

/** Commands that change how the selected objects lie to each other. */
export const arrangeCommands = {
  align_left: { type: 'align', to: 'left' },
  align_center: { type: 'align', to: 'center' },
  align_right: { type: 'align', to: 'right' },
  align_top: { type: 'align', to: 'top' },
  align_middle: { type: 'align', to: 'middle' },
  align_bottom: { type: 'align', to: 'bottom' },
  distribute_x: { type: 'distribute', along: 'x' },
  distribute_y: { type: 'distribute', along: 'y' },
  frame_selection: { type: 'frame_selection' },
  group: { type: 'group' },
  lock: { type: 'lock' },
  to_back: { type: 'to_back' },
  to_bottom: { type: 'to_bottom' },
  to_front: { type: 'to_front' },
  to_top: { type: 'to_top' },
  ungroup: { type: 'ungroup' },
  unlock: { type: 'unlock' },
} as const satisfies Record<string, Command>;
export type ArrangeAction = keyof typeof arrangeCommands;

/** Commands for selected connectors. */
export const connectorCommands = {
  reverse: { type: 'reverse' },
  loosen_ends: { type: 'loosen_ends' },
  choose_start: { type: 'choose_end', end: 'start' },
  choose_end: { type: 'choose_end', end: 'end' },
  insert_step: { type: 'insert_step' },
  add_caption: { type: 'add_caption' },
  choose_caption: { type: 'choose_caption' },
} as const satisfies Record<string, Command>;
export type ConnectorAction = keyof typeof connectorCommands;

/** What a person can do with selected objects, by key, menu or bar. */
export type ObjectAction =
  | ArrangeAction
  | ConnectorAction
  | ConvertAction
  | HidingAction
  | 'assign'
  | 'assign_me'
  | 'release_me'
  | 'unassign'
  | 'bend'
  | 'clear_contents'
  | 'copy'
  | 'copy_link'
  | 'copy_style'
  | 'cut'
  | 'duplicate'
  | 'even_sizes'
  | 'free_sizes'
  | 'grid'
  | 'info'
  | 'measures'
  | 'paste'
  | 'paste_style'
  | 'protect'
  | 'report'
  | 'select_similar'
  | 'stack'
  | 'unprotect';
