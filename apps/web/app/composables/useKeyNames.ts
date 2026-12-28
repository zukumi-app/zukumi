import type { TextKey } from './useText';
import { isMac } from '../keyboard/platform';
import type { CommandName } from '../commands';
import type { KeyCap } from '../look/key-cap';
import { announcedKeys, shownKeys, systemKey } from '../keyboard/shown-shortcuts';
import { ownKeys } from '../session/session';

type KeyText = Extract<TextKey, `keys.${string}`>;

const words: Readonly<Record<string, KeyText>> = {
  Control: 'keys.control',
  Shift: 'keys.shift',
  Alt: 'keys.alt',
  Delete: 'keys.delete',
  Backspace: 'keys.backspace',
  Enter: 'keys.enter',
  Tab: 'keys.tab',
  Escape: 'keys.escape',
  Space: 'keys.space',
  PageUp: 'keys.pageUp',
  PageDown: 'keys.pageDown',
};

const signs: Readonly<Record<string, KeyText>> = {
  '⌘': 'keys.command',
  '⇧': 'keys.shift',
  '⌥': 'keys.option',
  '↑': 'keys.arrowUp',
  '↓': 'keys.arrowDown',
  '←': 'keys.arrowLeft',
  '→': 'keys.arrowRight',
};

/** Keys as they are printed on keyboards in the language of the person. */
export function useKeyNames(): {
  capOf: (key: string) => KeyCap;
  keysOf: (command: CommandName) => KeyCap[];
  /** For `aria-keyshortcuts`. */
  announcedKeysOf: (command: CommandName) => string | undefined;
} {
  const text = useText();
  function capOf(key: string): KeyCap {
    const shown = systemKey(key, isMac);
    const sign = signs[shown];
    if (sign !== undefined) return { value: shown, role: 'img', 'aria-label': text(sign) };
    const word = words[shown];
    return { value: word === undefined ? shown : text(word) };
  }
  return {
    capOf,
    keysOf: (command) => shownKeys(command, ownKeys.value, isMac).map(capOf),
    announcedKeysOf: (command) => announcedKeys(command, ownKeys.value, isMac),
  };
}
