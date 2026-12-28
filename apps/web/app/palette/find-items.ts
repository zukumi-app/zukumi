import { foldText } from '@zukumi/model';

export interface PaletteItem {
  readonly id: string;
  readonly label: string;
  /** Further words that lead to it. */
  readonly words: string;
}

const fold = (text: string): string => foldText(text).folded;

/** Items with every word of the search. Names count more than other words, then what was used last. */
export function findItems<Item extends PaletteItem>(
  search: string,
  items: readonly Item[],
  recent: readonly string[],
): Item[] {
  const whole = fold(search.trim());
  const wanted = whole.split(/\s+/).filter(Boolean);

  function rankOf({ label, words }: Item): number | null {
    const name = fold(label);
    if (name.startsWith(whole)) return 0;
    if (wanted.every((word) => name.includes(word))) return 1;
    const all = `${name} ${fold(words)}`;
    return wanted.every((word) => all.includes(word)) ? 2 : null;
  }
  const age = ({ id }: Item): number => (recent.includes(id) ? recent.indexOf(id) : recent.length);

  return items
    .flatMap((item) => {
      const rank = rankOf(item);
      return rank === null ? [] : [{ item, rank }];
    })
    .toSorted((a, b) => (a.rank === b.rank ? age(a.item) - age(b.item) : a.rank - b.rank))
    .map(({ item }) => item);
}
