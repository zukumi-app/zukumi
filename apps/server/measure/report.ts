import { appendFileSync } from 'node:fs';

/** Value below which the given share of all values lies. */
export function percentile(values: readonly number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? Number.NaN;
}

export function report(title: string, values: Readonly<Record<string, number | string>>): void {
  const lines = Object.entries(values).map(
    ([name, value]) => `  ${name}: ${typeof value === 'number' ? value.toFixed(1) : value}`,
  );
  process.stdout.write(`\n${title}\n${lines.join('\n')}\n`);
}

/** Median and 95th percentile of times in milliseconds. */
export function times(name: string, values: readonly number[]): Record<string, number> {
  return {
    [`${name}, median ms`]: percentile(values, 0.5),
    [`${name}, p95 ms`]: percentile(values, 0.95),
  };
}

/** Adds something to the file the caller names, for a table of all measurements. */
export function save(...values: readonly object[]): void {
  const file = process.env['MEASURED_VALUES'];
  if (file === undefined) return;
  appendFileSync(file, values.map((value) => `${JSON.stringify(value)}\n`).join(''));
}
