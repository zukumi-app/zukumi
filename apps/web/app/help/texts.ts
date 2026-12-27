import type english from './texts/en.json';

export type HelpTexts = typeof english;

const tables = import.meta.glob<HelpTexts>('./texts/*.json', { import: 'default' });

/** Longer than all other texts together, so they load only with the help, in one language. */
export async function loadHelpTexts(language: string): Promise<HelpTexts> {
  const load = tables[`./texts/${language}.json`];
  if (load === undefined) throw new Error(`There is no help in "${language}"`);
  return load();
}
