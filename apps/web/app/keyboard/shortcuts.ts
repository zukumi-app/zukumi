import { commandOf, type CommandName } from '../commands';
import type { BoardAction } from '../commands/command';
import { capsOf, isTyped, matchesChord, type KeyChord, type KeyInput } from '../commands/key-chord';
import { commandFor, keysFor, type OwnKeys } from '../commands/own-keys';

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
  const { canFollowFromField, focus, isMac, ownKeys, singleKeys, typesIntoSelection } = situation;
  if (key.isComposing || focus === 'dialog') return null;
  const arrow = arrows[key.key];
  if (arrow !== undefined && !key.ctrlKey && !key.metaKey && !key.altKey) {
    if (focus !== 'canvas') return null;
    const step = key.shiftKey ? 10 : 1;
    const action = { type: 'nudge', dx: arrow[0] * step, dy: arrow[1] * step } as const;
    return { action, actsOnRelease: false };
  }
  const isInField = focus === 'field';
  const takesTyped = singleKeys && !typesIntoSelection && !isInField;
  const found = commandFor(
    key,
    ownKeys,
    isMac,
    ({ action, scope, isLeftToBrowser }, chord) =>
      isLeftToBrowser !== true &&
      (scope === 'fields' ||
        focus === 'canvas' ||
        (scope === 'page' && !isInField) ||
        (action.type === 'follow' && isInField && canFollowFromField)) &&
      (takesTyped || !isTyped(chord)),
  );
  if (found === undefined) return null;
  return { action: found.action, actsOnRelease: matchesChord(heldKey, key, isMac) };
}

/** The first combination of a command. `Mod` is already the key of the system. */
export function shownKeys(name: CommandName, own: OwnKeys, isMac: boolean): string[] {
  const [first] = keysFor(name, own);
  return first === undefined ? [] : capsOf(first).map((key) => systemKey(key, isMac));
}

export function systemKey(key: string, isMac: boolean): string {
  if (key === 'ArrowUp') return '↑';
  if (key === 'ArrowDown') return '↓';
  if (key === 'ArrowLeft') return '←';
  if (key === 'ArrowRight') return '→';
  if (key === 'Alt') return isMac ? '⌥' : 'Alt';
  if (key === 'Shift') return isMac ? '⇧' : 'Shift';
  if (key === 'Mod') return isMac ? '⌘' : 'Control';
  return key;
}

/** Notation for `aria-keyshortcuts`. */
export function announcedKeys(name: CommandName, own: OwnKeys, isMac: boolean): string | undefined {
  const [first] = keysFor(name, own);
  if (first === undefined) return undefined;
  return capsOf(first)
    .map((key) => (key === 'Mod' ? (isMac ? 'Meta' : 'Control') : key))
    .join('+');
}

/** Whether a key moves the view although it could also produce a character. */
export function isViewKey(key: KeyInput): boolean {
  const chords = [...commandOf.show_all.keys, ...commandOf.show_selection.keys];
  return key.altKey && chords.some((chord) => matchesChord(chord, key, false));
}
