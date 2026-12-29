/**
 * Order of names for everybody. Digits count as numbers, so that “Board 10” follows “Board 9”. For
 * names in Latin letters, all languages of the user interface but Chinese agree with it. The database
 * has a collation with the same rules.
 */
export const { compare: compareNames } = new Intl.Collator('und', { numeric: true });
