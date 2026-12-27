import { languages } from './languages.ts';

const order = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;

/** The forms a text with a count has in a table, in this order. */
export function pluralForms(language: string): Intl.LDMLPluralRule[] {
  const { pluralCategories } = new Intl.PluralRules(language).resolvedOptions();
  return order.filter((form) => pluralCategories.includes(form));
}

/** Finds the place of the form for a count. */
export function pluralRule(language: string): (count: number) => number {
  const rules = new Intl.PluralRules(language);
  const forms = pluralForms(language);
  return (count) => forms.indexOf(rules.select(count));
}

/** Without a rule, the library knows only those of English. */
export const pluralRules = Object.fromEntries(
  languages.map(({ code }) => [code, pluralRule(code)]),
);
