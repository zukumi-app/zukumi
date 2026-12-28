/** Two letters for a name: of its first and last word, or the start of the only one. */
export function lettersOf(name: string): string {
  const words = name.trim().split(/\s+/u);
  const [first = '', last = ''] = [words[0], words.at(-1)];
  const [start = '', second = ''] = signsOf(first);
  const other = words.length > 1 ? (signsOf(last)[0] ?? '').toLocaleUpperCase() : second;
  return start.toLocaleUpperCase() + other;
}

/** What a reader sees as one letter can consist of several characters. */
function signsOf(word: string): string[] {
  return Array.from(new Intl.Segmenter().segment(word), ({ segment }) => segment);
}
