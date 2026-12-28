import type { HelpTexts } from '~~/i18n/texts';

export type { HelpTexts };

const files = import.meta.glob<HelpTexts>('../../.data/locales/*/help.json', {
  import: 'default',
  // The build writes them into a hidden directory.
  exhaustive: true,
});

/** Longer than all other texts together, so they load only with the help, in one language. */
export async function loadHelpTexts(language: string): Promise<HelpTexts> {
  const load = files[`../../.data/locales/${language}/help.json`];
  if (load === undefined) throw new Error(`There is no help in "${language}"`);
  return load();
}
