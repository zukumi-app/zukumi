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

export const isSign = (key: string): boolean => /^[^\p{L}\d]$/u.test(key);

export function matchesChord(chord: KeyChord, input: KeyInput, isMac: boolean): boolean {
  const countsHere = chord.on === undefined || (chord.on === 'mac') === isMac;
  return countsHere && hasModifiers(chord, input, isMac) && hasKey(chord, input);
}

function hasModifiers(
  { mod = false, alt = false, control = false }: KeyChord,
  { metaKey, ctrlKey, altKey }: KeyInput,
  isMac: boolean,
): boolean {
  const [main, other] = isMac ? [metaKey, ctrlKey] : [ctrlKey, metaKey];
  return main === mod && other === control && altKey === alt;
}

function hasKey({ key, shift = false, alt = false }: KeyChord, input: KeyInput): boolean {
  // Whether a sign needs Shift depends on the keyboard.
  if (!isSign(key) && input.shiftKey !== shift) return false;
  // Shift and Alt turn digits into other characters, so there the place of the key counts.
  if (/^\d$/.test(key) && (shift || alt)) return input.code === `Digit${key}`;
  return key.length === 1 ? input.key.toLowerCase() === key : input.key === key;
}

/** Without a modifier the keys could also be meant as text. */
export function isTyped({ key, mod, alt, control }: KeyChord): boolean {
  return key.length === 1 && mod !== true && alt !== true && control !== true;
}
