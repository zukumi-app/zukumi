import { appendFileSync } from 'node:fs';

/** One value of a measurement, for a table of all of them. */
export interface Measured {
  readonly requirement: string;
  /** What was measured, on which board. */
  readonly subject: string;
  readonly key: string;
  /** `cases` counts those that failed. */
  readonly unit: 'ms' | '%' | 'cases';
  /** `null` if this run could not measure it. */
  readonly value: number | null;
  /** The most that is allowed, or `null` if the quality requirements name nothing. */
  readonly limit: number | null;
  /** The action with this value, if several were measured. */
  readonly action?: string;
}

/** Adds the values to the file the caller names. Without one, only the report on the screen counts. */
export function record(...values: readonly Measured[]): void {
  const file = process.env['MEASURED_VALUES'];
  if (file === undefined) return;
  appendFileSync(file, values.map((value) => `${JSON.stringify(value)}\n`).join(''));
}
