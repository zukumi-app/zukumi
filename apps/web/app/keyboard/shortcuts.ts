import { commandOf, type Command } from '../commands';
import type { BoardAction } from '../commands/command';
import { isTyped, matchesChord, type KeyChord, type KeyInput } from '../commands/key-chord';
import { commandFor, type OwnKeys } from '../commands/own-keys';

export interface KeySituation {
  readonly isMac: boolean;
  /** Where the focus is. Dialogs, menus and other controls keep their keys to themselves. */
  readonly focus: 'canvas' | 'field' | 'control' | 'dialog';
  /** The focus is in the still empty field of an object that another one can follow. */
  readonly canFollowFromField: boolean;
  /** A character continues the text of the one selected object instead of being a shortcut. */
  readonly typesIntoSelection: boolean;
  /** The person can switch off shortcuts made of a single character. */
  readonly singleKeys: boolean;
  readonly ownKeys: OwnKeys;
}

const arrows: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Short it chooses a tool, held it makes room. */
const heldKey: KeyChord = { key: 'r' };

export interface FoundAction {
  readonly action: BoardAction;
  /** Acts when the key is let go. */
  readonly actsOnRelease: boolean;
}

/** Whether the key makes room between objects for as long as it is down. Nobody can change it. */
export function holdsRoom(key: KeyInput, situation: KeySituation): boolean {
  const { focus, isMac, singleKeys, typesIntoSelection } = situation;
  const isOnBoard = focus === 'canvas' || focus === 'control';
  return (
    isOnBoard &&
    singleKeys &&
    !typesIntoSelection &&
    !key.isComposing &&
    matchesChord(heldKey, key, isMac)
  );
}

export function actionFor(key: KeyInput, situation: KeySituation): FoundAction | null {
  const { focus, isMac, ownKeys, singleKeys, typesIntoSelection } = situation;
  if (key.isComposing || focus === 'dialog') return null;
  const nudge = nudgeOf(key);
  if (nudge !== null) return focus === 'canvas' ? { action: nudge, actsOnRelease: false } : null;
  const takesTyped = singleKeys && !typesIntoSelection && focus !== 'field';
  const found = commandFor(
    key,
    ownKeys,
    isMac,
    (command, chord) => isWithinReach(command, situation) && (takesTyped || !isTyped(chord)),
  );
  if (found === undefined) return null;
  return { action: found.action, actsOnRelease: matchesChord(heldKey, key, isMac) };
}

/** An arrow key without any key beside it but Shift, which goes further. */
function nudgeOf({ key, ctrlKey, metaKey, altKey, shiftKey }: KeyInput): BoardAction | null {
  const arrow = arrows[key];
  if (arrow === undefined || ctrlKey || metaKey || altKey) return null;
  const step = shiftKey ? 10 : 1;
  return { type: 'nudge', dx: arrow[0] * step, dy: arrow[1] * step };
}

/** Whether a command reacts to its keys where the focus is. */
function isWithinReach(
  { action, scope, isLeftToBrowser }: Command,
  { focus, canFollowFromField }: KeySituation,
): boolean {
  if (isLeftToBrowser === true) return false;
  if (scope === 'fields' || focus === 'canvas') return true;
  return focus === 'field' ? action.type === 'follow' && canFollowFromField : scope === 'page';
}

/** Whether a key moves the view although it could also produce a character. */
export function isViewKey(key: KeyInput): boolean {
  const chords = [...commandOf.show_all.keys, ...commandOf.show_selection.keys];
  return key.altKey && chords.some((chord) => matchesChord(chord, key, false));
}
