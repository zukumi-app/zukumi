import type { CommandName } from '../commands';
import { capsOf } from '../commands/shown-chord';
import { keysFor, type OwnKeys } from '../commands/own-keys';

const arrowSigns: Readonly<Record<string, string>> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

const macSigns: Readonly<Record<string, string>> = { Alt: '⌥', Shift: '⇧', Mod: '⌘' };

const otherNames: Readonly<Record<string, string>> = { Mod: 'Control' };

/** The first combination of a command. `Mod` is already the key of the system. */
export function shownKeys(name: CommandName, own: OwnKeys, isMac: boolean): string[] {
  const [first] = keysFor(name, own);
  return first === undefined ? [] : capsOf(first).map((key) => systemKey(key, isMac));
}

export function systemKey(key: string, isMac: boolean): string {
  return arrowSigns[key] ?? (isMac ? macSigns[key] : otherNames[key]) ?? key;
}

/** Notation for `aria-keyshortcuts`. */
export function announcedKeys(name: CommandName, own: OwnKeys, isMac: boolean): string | undefined {
  const [first] = keysFor(name, own);
  if (first === undefined) return undefined;
  const main = isMac ? 'Meta' : 'Control';
  return capsOf(first)
    .map((key) => (key === 'Mod' ? main : key))
    .join('+');
}
