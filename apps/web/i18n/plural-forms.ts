import { languages, sourceLanguage } from './languages.ts';

const order = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;

/** The forms a text with a count has in a table, in this order. */
export function pluralForms(language: string): Intl.LDMLPluralRule[] {
  const { pluralCategories } = new Intl.PluralRules(language).resolvedOptions();
  return order.filter((form) => pluralCategories.includes(form));
}

/** Finds the place of the form for a count. */
export type PluralRule = (count: number) => number;

export function pluralRule(language: string): PluralRule {
  const rules = new Intl.PluralRules(language);
  const forms = pluralForms(language);
  return (count) => forms.indexOf(rules.select(count));
}

export type PluralRules = Readonly<Record<string, PluralRule>> &
  Readonly<Record<typeof sourceLanguage, PluralRule>>;

/** The rules of the languages people can choose. */
export const pluralRules: PluralRules = {
  [sourceLanguage]: pluralRule(sourceLanguage),
  ...Object.fromEntries(languages.map(({ code }) => [code, pluralRule(code)])),
};
