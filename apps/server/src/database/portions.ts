/** The database takes only so many values with one statement. */
const rowsAtOnce = 1_000;

/** Splits rows for one statement each. */
export function* portionsOf<Row>(rows: readonly Row[]): Generator<readonly Row[]> {
  for (let start = 0; start < rows.length; start += rowsAtOnce) {
    yield rows.slice(start, start + rowsAtOnce);
  }
}
