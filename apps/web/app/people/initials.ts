const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The first letters of the first and the last name, empty for somebody without a name. */
export function initialsOf(name: string | null): string {
  const words = (name ?? '').split(/\s+/).filter((word) => /^\p{L}/u.test(word));
  const [first, ...others] = words;
  return [first, others.at(-1)]
    .flatMap((word) => (word === undefined ? [] : firstCharacterOf(word)))
    .join('')
    .toLocaleUpperCase();
}

function firstCharacterOf(word: string): string {
  const [first] = segments.segment(word);
  return first?.segment ?? '';
}
