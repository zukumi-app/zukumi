import type { Side } from '@zukumi/model';
import type { ObjectAction } from '../selection/object-action';
import type { BoardAction, CommandDefinition } from './command';
import { printingKey, savingKey, type KeyChord } from './key-chord';

type ToolName = Extract<BoardAction, { type: 'tool' }>['tool'];
type PlainAction = Exclude<BoardAction['type'], 'tool' | 'shape' | 'pen' | 'nudge' | 'follow'>;
type More = Partial<Omit<CommandDefinition, 'action' | 'group' | 'keys'>>;

const usual = { level: 'simple', scope: 'page' } as const;

function tool(name: ToolName, key: string | null, more: More = {}): CommandDefinition {
  return {
    ...usual,
    group: 'tools',
    action: { type: 'tool', tool: name },
    keys: key === null ? [] : [{ key }],
    ...more,
  };
}

function shape(variant: 'rectangle' | 'ellipse', key: string): CommandDefinition {
  const action = { type: 'shape', variant } as const;
  return { ...usual, group: 'tools', action, icon: variant, needs: 'edit', keys: [{ key }] };
}

/** Beside the pen, not in the toolbar themselves. */
function pen(name: 'marker' | 'eraser', key: KeyChord): CommandDefinition {
  const action = { type: 'pen', pen: name } as const;
  return { ...usual, group: 'tools', action, icon: name, needs: 'edit', keys: [key] };
}

function follow(side: Side, key: string): CommandDefinition {
  const action = { type: 'follow', side } as const;
  return {
    ...usual,
    ...canvas,
    group: 'edit',
    action,
    needs: 'followable',
    menu: 'follow',
    keys: [{ key, mod: true }],
  };
}

function command(
  group: CommandDefinition['group'],
  type: PlainAction,
  keys: readonly KeyChord[],
  more: More = {},
): CommandDefinition {
  return { ...usual, group, action: { type }, keys, ...more };
}

/** Changes selected objects and is offered only when it would do something. */
function change(
  type: ObjectAction,
  keys: readonly KeyChord[],
  { offered = [type], ...more }: More & { offered?: readonly ObjectAction[] } = {},
): CommandDefinition {
  return command('edit', type, keys, { needs: { offered }, ...more });
}

const canvas = { scope: 'canvas' } as const;
const advanced = { level: 'advanced' } as const;
const fixed = { ...canvas, isFixed: true } as const;
const forKeys = { ...fixed, isForKeysOnly: true } as const;
const clipboard = { ...fixed, menu: 'clipboard', isLeftToBrowser: true } as const;
const layer = { ...canvas, menu: 'layer' } as const;
const style = { menu: 'style', ...advanced } as const;

const pens = {
  pen: tool('stroke', 'p', { icon: 'pen', needs: 'edit' }),
  marker: pen('marker', { key: 'p', shift: true }),
  eraser: pen('eraser', { key: 'e' }),
} as const;

/** The only list of commands. Keys, menus, tooltips and the overview of shortcuts follow from it. */
const definitions = {
  select: tool('select', 'v', { icon: 'select' }),
  hand: tool('hand', 'h', { icon: 'hand', ...advanced }),
  note: tool('note', 'n', { icon: 'noteNormal', needs: 'edit' }),
  text: tool('text', 't', { icon: 'text', needs: 'edit' }),
  shape: tool('shape', 's', { icon: 'rectangle', needs: 'edit' }),
  connector: tool('connector', 'l', { icon: 'connect', needs: 'edit' }),
  frame: tool('frame', 'f', { icon: 'frame', needs: 'edit', ...advanced }),
  ...pens,
  rectangle: shape('rectangle', 'r'),
  ellipse: shape('ellipse', 'o'),
  room: tool('room', null, { icon: 'room', needs: 'edit', ...advanced }),
  laser: {
    ...tool('laser', null, { icon: 'laser', needs: 'pointing', level: 'expert' }),
    keys: [{ key: 'l', shift: true }],
  },
  comment: tool('comment', 'c', { icon: 'comment', needs: 'comment', menu: 'connect' }),

  undo: command('edit', 'undo', [{ key: 'z', mod: true }], {
    icon: 'undo',
    needs: 'edit',
    menu: 'board',
  }),
  redo: command('edit', 'redo', [{ key: 'z', mod: true, shift: true }], {
    icon: 'redo',
    needs: 'edit',
    also: [{ key: 'y', mod: true, on: 'others' }],
  }),
  select_all: command('edit', 'select_all', [{ key: 'a', mod: true }], { menu: 'board' }),
  several: command('edit', 'several', [], { menu: 'choose' }),
  duplicate: change('duplicate', [{ key: 'd', mod: true }], { menu: 'first' }),
  copy: change('copy', [{ key: 'c', mod: true }], clipboard),
  cut: change('cut', [{ key: 'x', mod: true }], clipboard),
  paste: change('paste', [{ key: 'v', mod: true }], clipboard),
  copy_link: change('copy_link', [], { icon: 'link', menu: 'clipboard' }),
  connect: command('edit', 'connect', [], { needs: 'connectable', menu: 'connect' }),
  follow_right: follow('right', 'ArrowRight'),
  follow_bottom: follow('bottom', 'ArrowDown'),
  follow_left: follow('left', 'ArrowLeft'),
  follow_top: follow('top', 'ArrowUp'),
  assign: change('assign', [], { icon: 'people', menu: 'assign' }),
  unassign: change('unassign', [], { icon: 'people', menu: 'connect' }),
  assign_me: change('assign_me', [{ key: 'm', mod: true, shift: true }], {
    icon: 'people',
    menu: 'assign',
    offered: ['assign_me', 'release_me'],
  }),
  info: change('info', [], { icon: 'clock', menu: 'choose' }),
  report: change('report', [], { icon: 'flag', menu: 'more' }),
  convert_note: change('convert_note', [], { icon: 'noteNormal', menu: 'style' }),
  convert_shape: change('convert_shape', [], { icon: 'rectangle', menu: 'style' }),
  even_sizes: change('even_sizes', [], { icon: 'text', menu: 'style' }),
  free_sizes: change('free_sizes', [], { icon: 'text', menu: 'style' }),
  copy_style: change('copy_style', [], style),
  paste_style: change('paste_style', [], style),
  select_similar: change('select_similar', [], style),
  align_left: change('align_left', [], { icon: 'objectsLeft' }),
  align_center: change('align_center', [], { icon: 'objectsCenter' }),
  align_right: change('align_right', [], { icon: 'objectsRight' }),
  align_top: change('align_top', [], { icon: 'objectsTop' }),
  align_middle: change('align_middle', [], { icon: 'objectsMiddle' }),
  align_bottom: change('align_bottom', [], { icon: 'objectsBottom' }),
  distribute_x: change('distribute_x', [], { icon: 'distributeX' }),
  distribute_y: change('distribute_y', [], { icon: 'distributeY' }),
  grid: change('grid', [], { icon: 'grid', menu: 'arrange' }),
  stack: change('stack', [], { icon: 'stack', menu: 'arrange' }),
  frame_selection: change('frame_selection', [], { icon: 'frame', menu: 'arrange' }),
  group: change('group', [{ key: 'g', mod: true }], { icon: 'group', menu: 'arrange' }),
  ungroup: change('ungroup', [{ key: 'g', mod: true, shift: true }], {
    icon: 'ungroup',
    menu: 'arrange',
  }),
  to_front: change('to_front', [{ key: 'ArrowUp', mod: true, shift: true }], layer),
  to_back: change('to_back', [{ key: 'ArrowDown', mod: true, shift: true }], layer),
  to_top: change('to_top', [{ key: 'PageUp' }], layer),
  to_bottom: change('to_bottom', [{ key: 'PageDown' }], layer),
  lock: change('lock', [{ key: 'l', mod: true, shift: true }], {
    icon: 'lock',
    menu: 'place',
    offered: ['lock', 'unlock'],
  }),
  protect: change('protect', [], {
    icon: 'shield',
    menu: 'more',
    offered: ['protect', 'unprotect'],
  }),
  hide_from_others: change('hide_from_others', [], {
    icon: 'hidden',
    menu: 'more',
    offered: ['hide_from_others', 'show_to_others'],
  }),
  sort: command('edit', 'sort', [], { needs: 'notes', menu: 'arrange' }),
  deal: command('edit', 'deal', [], { needs: 'notes', menu: 'arrange', ...advanced }),
  make_room: command('edit', 'make_room', [], { icon: 'room', needs: 'edit', menu: 'board' }),
  reverse: change('reverse', [], { icon: 'swap', menu: 'connector' }),
  insert_step: change('insert_step', [], { icon: 'add', menu: 'connector' }),
  add_caption: change('add_caption', [], { icon: 'text', menu: 'connector' }),
  choose_caption: change('choose_caption', [], { menu: 'connector' }),
  loosen_ends: change('loosen_ends', [], { icon: 'connect', menu: 'connector' }),
  choose_start: change('choose_start', [], { menu: 'connector' }),
  choose_end: change('choose_end', [], { menu: 'connector' }),
  bend: change('bend', [], { icon: 'routeCurved', menu: 'connector' }),
  measures: change('measures', [], { icon: 'measures', menu: 'arrange' }),
  clear_contents: change('clear_contents', [], { icon: 'eraser', menu: 'style' }),
  move: command('edit', 'move', [], {
    icon: 'move',
    needs: 'movable',
    menu: 'place',
  }),
  delete: command('edit', 'delete', [{ key: 'Delete' }, { key: 'Backspace' }], {
    icon: 'trash',
    menu: 'remove',
    needs: 'movable',
    ...fixed,
  }),
  open: command('edit', 'open', [{ key: 'Enter' }, { key: 'F2' }], forKeys),

  zoom_in: command('view', 'zoom_in', [{ key: '+', mod: true }], {
    ...canvas,
    icon: 'add',
    also: [{ key: '=', mod: true }],
  }),
  zoom_out: command('view', 'zoom_out', [{ key: '-', mod: true }], { ...canvas, icon: 'minus' }),
  zoom_reset: command('view', 'zoom_reset', [{ key: '0', mod: true }], canvas),
  show_all: command(
    'view',
    'show_all',
    [
      { key: '1', shift: true },
      { key: '1', alt: true },
    ],
    { icon: 'all', menu: 'board' },
  ),
  show_selection: command(
    'view',
    'show_selection',
    [
      { key: '2', shift: true },
      { key: '2', alt: true },
    ],
    { needs: 'selection' },
  ),
  templates: command('edit', 'templates', [], { icon: 'template', needs: 'edit' }),
  hidden_writing: command('edit', 'hidden_writing', [], { needs: 'round' }),
  frames: command('view', 'frames', [], { icon: 'frames', menu: 'board' }),
  outline: command('view', 'outline', [], { icon: 'list', menu: 'board' }),
  map: command('view', 'map', [{ key: 'm' }], { icon: 'map' }),
  export: command('view', 'export', [savingKey], {
    icon: 'download',
    needs: 'export',
    menu: 'more',
    scope: 'fields',
  }),
  print: command('view', 'print', [printingKey], {
    icon: 'print',
    needs: 'export',
    menu: 'board',
    scope: 'fields',
  }),
  pointers: command('view', 'pointers', [], { icon: 'pointers' }),

  focus_next: command('navigation', 'focus_next', [{ key: 'Tab' }], forKeys),
  focus_previous: command('navigation', 'focus_previous', [{ key: 'Tab', shift: true }], forKeys),
  next_area: command('navigation', 'next_area', [{ key: 'F6' }], { ...forKeys, scope: 'page' }),
  menu: command('navigation', 'menu', [{ key: 'F10', shift: true }], {
    ...forKeys,
    also: [{ key: 'ContextMenu' }, { key: 'Enter', control: true, on: 'mac' }],
  }),
  search: command('navigation', 'search', [{ key: 'f', mod: true }], {
    icon: 'search',
    menu: 'board',
    scope: 'fields',
  }),
  cancel: command('navigation', 'cancel', [{ key: 'Escape' }], forKeys),
  help: command('navigation', 'help', [{ key: '?' }], { icon: 'help' }),
  palette: command('navigation', 'palette', [{ key: 'k', mod: true }], { isForKeysOnly: true }),
} satisfies Record<string, CommandDefinition>;

export type CommandName = keyof typeof definitions;
export interface Command extends CommandDefinition {
  /** Its text stands under the same name in the tables. */
  readonly name: CommandName;
}

export const commandOf: Readonly<Record<CommandName, CommandDefinition>> = definitions;
export const commands: readonly Command[] = (Object.keys(definitions) as CommandName[]).map(
  (name) => ({ name, ...commandOf[name] }),
);
