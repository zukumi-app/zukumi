const lists = import.meta.glob<string[]>('./common-words/*.json', { import: 'default' });

/** Words of a language that say nothing about a topic, already folded. Empty if there is no list. */
export async function loadCommonWords(language: string): Promise<ReadonlySet<string>> {
  const load = lists[`./common-words/${language}.json`];
  return new Set(load === undefined ? [] : await load());
}
