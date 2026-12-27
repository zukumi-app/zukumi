import type { KeyChord as OwnChord } from '@zukumi/model';
import { commandOf, commands, type CommandName } from '.';
import { isSameChord, type KeyChord, type KeyInput } from './key-chord';
import { keysFor, type OwnKeys } from './own-keys';

export const changeableCommands = commands.filter(({ isFixed }) => isFixed !== true);

/** Gives a command its keys. Another command that had them loses them. */
export function withKeys(own: OwnKeys, name: CommandName, chord: OwnChord): OwnKeys {
  const losing = changeableCommands.filter(
    (other) =>
      other.name !== name && keysFor(other.name, own).some((key) => isSameChord(key, chord)),
  );
  const { [name]: _former, ...others } = own;
  const [usual] = commandOf[name].keys;
  return {
    ...others,
    ...Object.fromEntries(losing.map((other) => [other.name, null])),
    ...(usual !== undefined && isSameChord(usual, chord) ? {} : { [name]: chord }),
  };
}

export type ChordProblem =
  | { readonly type: 'reserved'; readonly by: 'browser' | 'system' | 'writing' | 'board' }
  | { readonly type: 'taken'; readonly command: CommandName };

const boardKeys = /^(Tab|Enter|Escape| |Arrow\w+|Delete|Backspace|ContextMenu|F6)$/;

/** Windows, tabs, reloading, address, printing, full screen and tools for developers. */
const ofBrowser = {
  plain: ['F1', 'F3', 'F5', 'F7', 'F11', 'F12'],
  mod: [...'tnwrlphj123456789'],
  modShift: [...'tnwrpijck'],
};
/** Looks and lists. The key of a link means the search for commands outside of a text. */
const ofWriting = { mod: [...'biu'], modShift: [...'x789'] };
/** Quitting, hiding and pictures of the screen. */
const ofMac = { mod: ['q', 'h', 'm', ','], modShift: [...'q3456'] };

function reservedBy(
  { key, mod = false, shift = false }: KeyChord,
  isMac: boolean,
): 'browser' | 'system' | 'writing' | 'board' | null {
  if (boardKeys.test(key)) return 'board';
  if (!mod) return ofBrowser.plain.includes(key) ? 'browser' : null;
  if (isMac && (shift ? ofMac.modShift : ofMac.mod).includes(key)) return 'system';
  if ((shift ? ofBrowser.modShift : ofBrowser.mod).includes(key)) return 'browser';
  return ofWriting[shift ? 'modShift' : 'mod'].includes(key) ? 'writing' : null;
}

/** Why a command cannot simply have these keys. */
export function problemOf(
  chord: OwnChord,
  name: CommandName,
  own: OwnKeys,
  isMac: boolean,
): ChordProblem | null {
  const by = reservedBy(chord, isMac);
  if (by !== null) return { type: 'reserved', by };
  const other = commands.find(
    (command) =>
      command.name !== name && keysFor(command.name, own).some((key) => isSameChord(key, chord)),
  );
  if (other === undefined) return null;
  return other.isFixed === true
    ? { type: 'reserved', by: 'board' }
    : { type: 'taken', command: other.name };
}

/**
 * The keys that were pressed. `null` for a modifier on its own, `unusable` for characters that other
 * keyboards do not have.
 */
export function pressedChord(input: KeyInput, isMac: boolean): OwnChord | 'unusable' | null {
  const { key, code, shiftKey, altKey } = input;
  if (/^(Shift|Control|Alt|AltGraph|Meta|CapsLock)$/.test(key)) return null;
  const isOtherControl = isMac ? input.ctrlKey : input.metaKey;
  if (input.isComposing || isOtherControl) return 'unusable';
  const mod = isMac ? input.metaKey : input.ctrlKey;
  const digit = /^Digit(\d)$/.exec(code)?.[1];
  if (digit !== undefined && (shiftKey || altKey)) {
    return altKey && mod ? 'unusable' : { key: digit, mod, shift: shiftKey, alt: altKey };
  }
  const isCommon =
    /^[!-~]$/.test(key) || /^(F\d+|Tab|Enter|Escape|Arrow\w+|Delete|Backspace)$/.test(key);
  if (altKey || !(isCommon || key === ' ')) return 'unusable';
  const isSign = /^[^a-z\d]$/i.test(key);
  return {
    key: key.length === 1 ? key.toLowerCase() : key,
    mod,
    shift: shiftKey && !isSign,
    alt: false,
  };
}
