export interface MessageTree {
  readonly [key: string]: string | MessageTree;
}

export function isMessageTree(value: unknown): value is MessageTree {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === 'string' || isMessageTree(entry))
  );
}

/** Private-use language tag of the artificial language. It is never offered to people. */
export const pseudoLocale = 'qps';

const accents: Readonly<Record<string, string>> = {
  a: 'å',
  c: 'ç',
  e: 'é',
  i: 'î',
  n: 'ñ',
  o: 'ö',
  s: 'š',
  u: 'û',
  y: 'ý',
  A: 'Å',
  C: 'Ç',
  E: 'É',
  I: 'Î',
  N: 'Ñ',
  O: 'Ö',
  S: 'Š',
  U: 'Û',
  Y: 'Ý',
};

/** Short words grow most in other languages. */
const shortText = 10;

/** Lengthens every text by at least 40 %, short ones twofold, and adds accents. Placeholders and plural forms stay. */
export function pseudoLocalize(messages: MessageTree): MessageTree {
  return Object.fromEntries(
    Object.entries(messages).map(([key, value]) => [
      key,
      typeof value === 'string' ? value.split('|').map(lengthen).join('|') : pseudoLocalize(value),
    ]),
  );
}

function lengthen(text: string): string {
  const accented = text
    .split(/(\{[^}]*\})/)
    .map((part) =>
      part.startsWith('{')
        ? part
        : part.replaceAll(/[a-z]/gi, (letter) => accents[letter] ?? letter),
    )
    .join('');
  // Lines can break here as between the words of a longer language.
  const length = text.trim().length;
  const padding = '~'
    .repeat(Math.ceil(length * (length <= shortText ? 1 : 0.4)))
    .replaceAll(/~{10}(?=~)/g, '$& ');
  return accented.replace(/(\s*)$/, `${padding}$1`);
}
