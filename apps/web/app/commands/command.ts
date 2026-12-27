import type { Level, ShapeVariant, Side } from '@zukumi/model';
import type { IconName } from '../look/icons';
import type { ObjectAction } from '../selection/object-action';
import type { KeyChord } from './key-chord';

/** Everything a command can do on a board. */
export type BoardAction =
  | {
      readonly type: 'tool';
      readonly tool:
        | 'select'
        | 'hand'
        | 'note'
        | 'text'
        | 'shape'
        | 'connector'
        | 'frame'
        | 'stroke'
        | 'comment'
        | 'room'
        | 'laser';
    }
  | { readonly type: 'shape'; readonly variant: Extract<ShapeVariant, 'rectangle' | 'ellipse'> }
  | { readonly type: 'pen'; readonly pen: 'marker' | 'eraser' }
  | { readonly type: 'nudge'; readonly dx: number; readonly dy: number }
  | { readonly type: 'follow'; readonly side: Side }
  | {
      readonly type:
        | ObjectAction
        | 'undo'
        | 'redo'
        | 'select_all'
        | 'delete'
        | 'move'
        | 'connect'
        | 'sort'
        | 'deal'
        | 'make_room'
        | 'several'
        | 'open'
        | 'cancel'
        | 'focus_next'
        | 'focus_previous'
        | 'menu'
        | 'zoom_in'
        | 'zoom_out'
        | 'zoom_reset'
        | 'show_all'
        | 'show_selection'
        | 'frames'
        | 'outline'
        | 'pointers'
        | 'templates'
        | 'hidden_writing'
        | 'map'
        | 'export'
        | 'print'
        | 'next_area'
        | 'palette'
        | 'search'
        | 'help';
    };

export const commandGroups = ['tools', 'edit', 'view', 'navigation'] as const;
export type CommandGroup = (typeof commandGroups)[number];

/** Commands that stand together in the menu for objects. */
export type MenuPart =
  | 'first'
  | 'clipboard'
  | 'style'
  | 'connect'
  | 'assign'
  | 'follow'
  | 'connector'
  | 'layer'
  | 'arrange'
  | 'place'
  | 'choose'
  | 'more'
  | 'board'
  | 'remove';

/** What has to be true before a command is offered. */
export type Requirement =
  /** The person may change objects. */
  | 'edit'
  /** The person may write comments. */
  | 'comment'
  /** Everybody can see who points where. */
  | 'pointing'
  | 'selection'
  /** The person may save the board as a file. */
  | 'export'
  /** Something is selected that can be moved and deleted. */
  | 'movable'
  /** Several notes are selected that can be put in order. */
  | 'notes'
  /** The person may start a round, and none is running. */
  | 'round'
  /** Connectors can be attached to everything that is selected. */
  | 'connectable'
  /** A single object is selected that another one can follow. */
  | 'followable'
  | { readonly offered: readonly ObjectAction[] };

export interface CommandDefinition {
  readonly group: CommandGroup;
  readonly action: BoardAction;
  readonly icon?: IconName;
  /** From this level on outside of "More". */
  readonly level: Level;
  readonly needs?: Requirement;
  /** Its place in the menu for objects. */
  readonly menu?: MenuPart;
  /** The first one stands in menus and tooltips. */
  readonly keys: readonly KeyChord[];
  /** Further keys that work without being mentioned. */
  readonly also?: readonly KeyChord[];
  /**
   * `canvas`: only with the focus on the board. `page`: everywhere outside of fields and dialogs.
   * `fields`: also while someone writes.
   */
  readonly scope: 'canvas' | 'page' | 'fields';
  /** Nobody can choose other keys, because hands and other programs rely on them. */
  readonly isFixed?: boolean;
  /** Means nothing without the keyboard, so the search for commands leaves it out. */
  readonly isForKeysOnly?: boolean;
  /** The browser turns the keys into events of the clipboard. */
  readonly isLeftToBrowser?: boolean;
}

export interface CommandContext {
  readonly mayEdit: boolean;
  readonly mayComment: boolean;
  readonly mayExport: boolean;
  /** Nobody may while the board keeps to itself who works where. */
  readonly canPoint: boolean;
  readonly hasSelection: boolean;
  readonly hasMovable: boolean;
  readonly canConnect: boolean;
  readonly canFollow: boolean;
  readonly canArrange: boolean;
  readonly canStartRound: boolean;
  /** Whether the person sees the pointers of others. */
  readonly showsPointers: boolean;
  readonly offered: ReadonlySet<ObjectAction>;
  /** Shown because people look for them there, but without an effect right now. */
  readonly idle: ReadonlySet<ObjectAction>;
}

/** Whether a command is shown, but cannot be chosen. */
export function isIdle(
  { action }: Pick<CommandDefinition, 'action'>,
  { idle }: Pick<CommandContext, 'idle'>,
): boolean {
  return [...idle].some((type) => type === action.type);
}

/** What is not available does not appear anywhere. */
export function isAvailable(
  { needs }: Pick<CommandDefinition, 'needs'>,
  {
    mayEdit,
    mayComment,
    mayExport,
    canPoint,
    hasSelection,
    hasMovable,
    canConnect,
    canFollow,
    canArrange,
    canStartRound,
    offered,
  }: CommandContext,
): boolean {
  if (needs === undefined) return true;
  if (needs === 'edit') return mayEdit;
  if (needs === 'comment') return mayComment;
  if (needs === 'export') return mayExport;
  if (needs === 'pointing') return canPoint;
  if (needs === 'selection') return hasSelection;
  if (needs === 'movable') return mayEdit && hasMovable;
  if (needs === 'notes') return canArrange;
  if (needs === 'round') return canStartRound;
  if (needs === 'connectable') return canConnect;
  if (needs === 'followable') return canFollow;
  return needs.offered.some((action) => offered.has(action));
}
