export interface Term {
  readonly english: string;
  /** Any of these shows that the agreed word is used, in whatever form the sentence needs. */
  readonly accepted: readonly string[];
}

/** Reads the table "English | Term | Stems". Without stems, the term itself has to appear. */
export function readTerms(glossary: string): Term[] {
  return glossary
    .split('\n')
    .filter((line) => line.startsWith('| '))
    .slice(1)
    .flatMap((line) => {
      const [, english = '', term = '', stems = ''] = line.split('|').map((cell) => cell.trim());
      if (/^-+$/.test(english)) return [];
      const accepted = (stems === '' ? term : stems).split(', ').map((word) => word.toLowerCase());
      return [{ english: english.toLowerCase(), accepted }];
    });
}

/** Lists agreed words that the source uses and the translation does not. */
export function findMissingTerms(source: string, text: string, terms: readonly Term[]): string[] {
  const translated = text.toLowerCase();
  let rest = source.toLowerCase().replaceAll(/\{[^}]*\}/g, ' ');
  // A longer term is a thing of its own, such as "hidden note".
  const longestFirst = terms.toSorted((a, b) => b.english.length - a.english.length);
  return longestFirst.flatMap(({ english, accepted }) => {
    const pattern = new RegExp(
      `\\b${english.replaceAll(/[^\w\s]/g, String.raw`\${RegExp.escape(english)}`)}s?\\b`,
      'g',
    );
    if (!pattern.test(rest)) return [];
    rest = rest.replaceAll(pattern, ' ');
    return accepted.some((word) => translated.includes(word))
      ? []
      : [`"${english}" is called "${accepted.join('" or "')}"`];
  });
}
