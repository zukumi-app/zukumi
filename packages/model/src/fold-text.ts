export interface FoldedText {
  readonly folded: string;
  /**
   * Start of the original character that a position of the folded text belongs to, in UTF-16 units.
   * The end of the folded text leads to the end of the original.
   */
  readonly originAt: (index: number) => number;
}

/** Text for searching: without case and accents, ß equals ss. */
export function foldText(text: string): FoldedText {
  let origins: readonly number[] | null = null;
  return {
    folded: fold(text),
    // Most texts contain no hit, so the positions wait until someone asks.
    originAt: (index) => {
      origins ??= originsOf(text);
      return origins[index] ?? text.length;
    },
  };
}

function fold(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/\p{M}+/gu, '')
      .toLowerCase()
      .replaceAll('ß', 'ss')
      // The same letter, which is only written differently at the end of a word.
      .replaceAll('ς', 'σ')
  );
}

/** Folding character by character gives the same lengths as folding the whole text. */
function originsOf(text: string): number[] {
  const origins: number[] = [];
  let start = 0;
  for (const character of text) {
    // Most characters are plain letters, and folding each of them would take most of the time.
    const length = character < '\u0080' ? 1 : fold(character).length;
    for (let unit = 0; unit < length; unit += 1) origins.push(start);
    start += character.length;
  }
  return origins;
}
