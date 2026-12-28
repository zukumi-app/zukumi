import { type KeyChord, isSign } from './key-chord';

export function isSameChord(first: KeyChord, second: KeyChord): boolean {
  return normal(first) === normal(second);
}

function normal({
  key,
  mod = false,
  shift = false,
  alt = false,
  control = false,
}: KeyChord): string {
  return [key, mod, isSign(key) || shift, alt, control].join();
}

/** Keys as shown, `Mod` stands for the main modifier of the system. */
export function capsOf({ key, mod, shift, alt, control }: KeyChord): string[] {
  return [
    ...(mod === true ? ['Mod'] : []),
    ...(control === true ? ['Control'] : []),
    ...(shift === true ? ['Shift'] : []),
    ...(alt === true ? ['Alt'] : []),
    capOf(key),
  ];
}

function capOf(key: string): string {
  if (key === '-') return '−';
  return key.length === 1 ? key.toUpperCase() : key;
}
