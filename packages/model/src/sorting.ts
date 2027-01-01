import type { Id } from './base.ts';
import { paperColors, type AnyPaper } from './colors.ts';
import { foldText } from './fold-text.ts';
import type { AuthorDisplay } from './http.ts';
import { labelNamesOf } from './label-names.ts';
import type { ObjectOf } from './objects.ts';
import { plainText } from './rich-text.ts';

const sortKeys = ['color', 'label', 'person', 'votes', 'keyword'] as const;
export type SortKey = (typeof sortKeys)[number];

/** What the notes of a column have in common. */
export type ColumnTitle =
  | { readonly type: 'color'; readonly color: AnyPaper }
  | { readonly type: 'label'; readonly label: string }
  | { readonly type: 'person'; readonly person: Id }
  | { readonly type: 'votes'; readonly votes: number }
  | { readonly type: 'keyword'; readonly word: string }
  /** Nothing of what was asked for. */
  | { readonly type: 'rest' };

export interface SortColumn {
  readonly title: ColumnTitle;
  readonly notes: readonly Id[];
}

export interface SortFacts {
  readonly votes: ReadonlyMap<Id, number>;
  /** Folded words that say nothing about what a text is about. */
  readonly commonWords: ReadonlySet<string>;
  /** With `never` nobody may sort by person, because the titles would name the writers. */
  readonly authorDisplay: AuthorDisplay;
}

type Note = ObjectOf<'note'>;

/** What notes can be sorted by here. */
export function offeredSortKeys({
  votes,
  authorDisplay,
}: Pick<SortFacts, 'votes' | 'authorDisplay'>): SortKey[] {
  return sortKeys.filter(
    (key) => (key !== 'votes' || votes.size > 0) && (key !== 'person' || authorDisplay !== 'never'),
  );
}

/**
 * Columns with notes in the order given. Without a writer a note takes no part in sorting by person,
 * because nobody may learn who has written it.
 */
export function arrangeInColumns(
  notes: readonly Note[],
  by: SortKey,
  { votes, commonWords, authorDisplay }: SortFacts,
): SortColumn[] {
  switch (by) {
    case 'color':
      return byColor(notes);
    case 'label':
      return byLabel(notes);
    case 'person': {
      if (authorDisplay === 'never') return [];
      const known = notes.filter(({ props }) => props.author !== null);
      return [...Map.groupBy(known, ({ props }) => props.author ?? '')].flatMap(([person, own]) =>
        column({ type: 'person', person }, own),
      );
    }
    case 'votes': {
      const byCount = Map.groupBy(notes, ({ id }) => votes.get(id) ?? 0);
      return [...byCount]
        .toSorted(([a], [b]) => b - a)
        .flatMap(([count, chosen]) => column({ type: 'votes', votes: count }, chosen));
    }
    case 'keyword':
      return byKeyword(notes, commonWords);
  }
}

function column(title: ColumnTitle, notes: readonly Note[]): SortColumn[] {
  return notes.length === 0 ? [] : [{ title, notes: notes.map(({ id }) => id) }];
}

/** The papers of the design first, then the colours people have mixed. */
function byColor(notes: readonly Note[]): SortColumn[] {
  const colors = new Set<AnyPaper>([...paperColors, ...notes.map(({ props }) => props.color)]);
  return [...colors].flatMap((color) =>
    column(
      { type: 'color', color },
      notes.filter(({ props }) => props.color === color),
    ),
  );
}

/** A note with several labels goes to the most common of them. */
function byLabel(notes: readonly Note[]): SortColumn[] {
  const names = new Map<string, string>();
  const features = new Map<Id, string[]>();
  for (const note of notes) {
    const labels = labelNamesOf(note);
    for (const label of labels) {
      const { folded } = foldText(label);
      if (!names.has(folded)) names.set(folded, label);
    }
    features.set(
      note.id,
      labels.map((label) => foldText(label).folded),
    );
  }
  return grouped(notes, features, 1, (folded) => ({
    type: 'label',
    label: names.get(folded) ?? folded,
  }));
}

const shortestWord = 4;

/** Notes that share a word. The words themselves come from the texts, nothing is looked up. */
function byKeyword(notes: readonly Note[], commonWords: ReadonlySet<string>): SortColumn[] {
  const spelled = new Map<string, string>();
  const features = new Map<Id, string[]>();
  for (const { id, texts } of notes) {
    const text = texts['text'] === undefined ? '' : plainText(texts['text'].content);
    const words = new Set<string>();
    for (const word of text.match(/[\p{L}\p{N}]+/gu) ?? []) {
      const { folded } = foldText(word);
      if (folded.length < shortestWord || commonWords.has(folded)) continue;
      words.add(folded);
      if (!spelled.has(folded)) spelled.set(folded, word);
    }
    features.set(id, [...words]);
  }
  return grouped(notes, features, 2, (folded) => ({
    type: 'keyword',
    word: spelled.get(folded) ?? folded,
  }));
}

/** Takes out the largest group again and again, until none is large enough. */
function grouped(
  notes: readonly Note[],
  features: ReadonlyMap<Id, readonly string[]>,
  smallest: number,
  titleOf: (feature: string) => ColumnTitle,
): SortColumn[] {
  const columns: SortColumn[] = [];
  let left = notes;
  for (;;) {
    const groups = new Map<string, Note[]>();
    for (const note of left) {
      for (const feature of features.get(note.id) ?? []) {
        groups.set(feature, [...(groups.get(feature) ?? []), note]);
      }
    }
    const [largest] = [...groups].toSorted(([a, some], [b, others]) => {
      const bySize = others.length - some.length;
      if (bySize !== 0) return bySize;
      return a < b ? -1 : 1;
    });
    if (largest === undefined || largest[1].length < smallest) break;
    const [feature, chosen] = largest;
    columns.push(...column(titleOf(feature), chosen));
    left = left.filter((note) => !chosen.includes(note));
  }
  return [...columns, ...column({ type: 'rest' }, left)];
}

/** Brings items into a random order. */
export type Shuffle = <T>(items: readonly T[]) => T[];

/** Every target gets the same number, or one more than others. Which ones is up to chance. */
export function dealEvenly<T>(
  notes: readonly Id[],
  targets: readonly T[],
  shuffle: Shuffle,
): Map<T, Id[]> {
  const mixed = shuffle(notes);
  const order = shuffle(targets);
  return new Map(
    targets.map((target) => {
      const position = order.indexOf(target);
      return [
        target,
        mixed.flatMap((note, index) => (index % order.length === position ? [note] : [])),
      ];
    }),
  );
}
