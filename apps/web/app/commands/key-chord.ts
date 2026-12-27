/** Keys pressed together. Letters and signs are compared by what the keyboard produces. */
export interface KeyChord {
  readonly key: string;
  /** The main modifier of the system: ⌘ on a Mac, otherwise Ctrl. */
  readonly mod?: boolean;
  readonly shift?: boolean;
  readonly alt?: boolean;
  /** The Ctrl key of a Mac. */
  readonly control?: boolean;
  /** Where it counts, if not everywhere. */
  readonly on?: 'mac' | 'others';
}

/** With this browsers save the page. */
export const savingKey: KeyChord = { key: 's', mod: true };
/** With this they print the page, bars and all. */
export const printingKey: KeyChord = { key: 'p', mod: true };

export type KeyInput = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing'
>;

const isSign = (key: string) => /^[^\p{L}\d]$/u.test(key);

export function matchesChord(chord: KeyChord, input: KeyInput, isMac: boolean): boolean {
  const { key, mod = false, shift = false, alt = false, control = false, on } = chord;
  if (on !== undefined && (on === 'mac') !== isMac) return false;
  const pressed = isMac
    ? { mod: input.metaKey, control: input.ctrlKey }
    : { mod: input.ctrlKey, control: input.metaKey };
  if (pressed.mod !== mod || pressed.control !== control || input.altKey !== alt) return false;
  // Whether a sign needs Shift depends on the keyboard.
  if (!isSign(key) && input.shiftKey !== shift) return false;
  // Shift and Alt turn digits into other characters, so there the place of the key counts.
  if (/^\d$/.test(key) && (shift || alt)) return input.code === `Digit${key}`;
  return key.length === 1 ? input.key.toLowerCase() === key : input.key === key;
}

export function isSameChord(first: KeyChord, second: KeyChord): boolean {
  const normal = ({ key, mod = false, shift = false, alt = false, control = false }: KeyChord) =>
    [key, mod, isSign(key) || shift, alt, control].join();
  return normal(first) === normal(second);
}

/** Without a modifier the keys could also be meant as text. */
export function isTyped({ key, mod, alt, control }: KeyChord): boolean {
  return key.length === 1 && mod !== true && alt !== true && control !== true;
}

/** Keys as shown, `Mod` stands for the main modifier of the system. */
export function capsOf({ key, mod, shift, alt, control }: KeyChord): string[] {
  return [
    ...(mod === true ? ['Mod'] : []),
    ...(control === true ? ['Control'] : []),
    ...(shift === true ? ['Shift'] : []),
    ...(alt === true ? ['Alt'] : []),
    key === '-' ? '−' : key.length === 1 ? key.toUpperCase() : key,
  ];
}
