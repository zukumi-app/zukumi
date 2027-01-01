/** Some of the text, and where it begins. */
export interface Part {
  readonly start: number;
  readonly text: string;
}

/** What stands between separators of one character. */
export function partsOf({ start, text }: Part, separator: string | RegExp): Part[] {
  let next = start;
  return text.split(separator).map((part) => {
    const own = { start: next, text: part };
    next += part.length + 1;
    return own;
  });
}
