import { languages, type Language } from '@zukumi/model';

/** The first language of the browser that Zukumi offers. */
export function offeredLanguage(browser: readonly string[]): Language | null {
  const offered = browser.flatMap((tag) =>
    languages.filter((language) => language === tag.toLowerCase().split('-')[0]),
  );
  return offered[0] ?? null;
}

/** The first that applies: choice of the person, languages of the browser, organization, English. */
export function languageFor(
  chosen: Language | null,
  browser: readonly string[],
  organization: Language = 'en',
): Language {
  return chosen ?? offeredLanguage(browser) ?? organization;
}
