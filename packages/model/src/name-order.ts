/**
 * Order of names for everybody. Digits count as numbers, so that “Board 10” follows “Board 9”. All
 * languages of the user interface agree with it. The database has a collation with the same rules.
 */
export const { compare: compareNames } = new Intl.Collator('und', { numeric: true });
