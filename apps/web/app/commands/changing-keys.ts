import type { KeyChord as OwnChord } from '@zukumi/model/service';
import { commandOf, commands, type CommandName } from '.';
import type { KeyChord, KeyInput } from './key-chord';
import { isSameChord } from './shown-chord';
import { keysFor, type OwnKeys } from './own-keys';

export const changeableCommands = commands.filter(({ isFixed }) => isFixed !== true);

/** Gives a command its keys. Another command that had them loses them. */
export function withKeys(own: OwnKeys, name: CommandName, chord: OwnChord): OwnKeys {
  const { keys } = commandOf[name];
  const [usual] = keys;
  const isUsual = usual !== undefined && isSameChord(usual, chord);
  // With the usual keys, the further ones of the command work again as well.
  const gained: readonly KeyChord[] = isUsual ? keys : [chord];
  const losing = changeableCommands.filter(
    (other) =>
      other.name !== name &&
      keysFor(other.name, own).some((key) => gained.some((one) => isSameChord(key, one))),
  );
  return {
    ...Object.fromEntries(Object.entries(own).filter(([other]) => other !== name)),
    ...Object.fromEntries(losing.map((other) => [other.name, null])),
    ...(isUsual ? {} : { [name]: chord }),
  };
}

export type ChordProblem =
  | { readonly type: 'reserved'; readonly by: 'browser' | 'system' | 'writing' | 'board' }
  | { readonly type: 'taken'; readonly command: CommandName };

const boardKeys = /^(Tab|Enter|Escape| |Arrow\w+|Delete|Backspace|ContextMenu|F6)$/;

/** Windows, tabs, reloading, address, printing, full screen and tools for developers. */
const ofBrowser = {
  plain: ['F1', 'F3', 'F5', 'F7', 'F11', 'F12'],
  mod: Array.from('tnwrlphj123456789'),
  modShift: Array.from('tnwrpijck'),
};
/** Looks and lists. The key of a link means the search for commands outside of a text. */
const ofWriting = { mod: Array.from('biu'), modShift: Array.from('x789') };
/** Quitting, hiding and pictures of the screen. */
const ofMac = { mod: ['q', 'h', 'm', ','], modShift: Array.from('q3456') };

function reservedBy(
  { key, mod, shift }: KeyChord,
  isMac: boolean,
): 'browser' | 'system' | 'writing' | 'board' | null {
  if (boardKeys.test(key)) return 'board';
  if (mod !== true) return ofBrowser.plain.includes(key) ? 'browser' : null;
  const held = shift === true ? 'modShift' : 'mod';
  if (isMac && ofMac[held].includes(key)) return 'system';
  if (ofBrowser[held].includes(key)) return 'browser';
  return ofWriting[held].includes(key) ? 'writing' : null;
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
  if (/^(Shift|Control|Alt|AltGraph|Meta|CapsLock)$/.test(input.key)) return null;
  const [mod, other] = isMac ? [input.metaKey, input.ctrlKey] : [input.ctrlKey, input.metaKey];
  if (input.isComposing || other) return 'unusable';
  return digitChord(input, mod) ?? plainChord(input, mod);
}

/** Shift and Alt turn digits into other characters, so there the place of the key counts. */
function digitChord(
  { code, shiftKey, altKey }: KeyInput,
  mod: boolean,
): OwnChord | 'unusable' | null {
  const digit = /^Digit(\d)$/.exec(code)?.[1];
  if (digit === undefined || !(shiftKey || altKey)) return null;
  return altKey && mod ? 'unusable' : { key: digit, mod, shift: shiftKey, alt: altKey };
}

function plainChord({ key, shiftKey, altKey }: KeyInput, mod: boolean): OwnChord | 'unusable' {
  const isCommon =
    /^[\x21-\x7E]$/.test(key) || /^(F\d+|Tab|Enter|Escape|Arrow\w+|Delete|Backspace)$/.test(key);
  if (altKey || !(isCommon || key === ' ')) return 'unusable';
  const isSign = /^[^a-z\d]$/i.test(key);
  return {
    key: key.length === 1 ? key.toLowerCase() : key,
    mod,
    shift: shiftKey && !isSign,
    alt: false,
  };
}
