import { globSync, readFileSync } from 'node:fs';
import { report } from './report.ts';

const rawColor =
  /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})\b(?![\w-])|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/gi;

/** Lists colour values that bypass the design tokens. */
export function findRawColors(path: string, source: string): string[] {
  return source
    .split('\n')
    .flatMap((line, index) =>
      [...line.matchAll(rawColor)].map(
        ([value]) => `${path}:${String(index + 1)} uses the raw colour "${value}"`,
      ),
    );
}

if (import.meta.main) {
  const files = globSync(['apps/web/app/**/*.{vue,ts,css}', 'packages/engine/src/**/*.ts']);
  report(
    'Design values',
    files.flatMap((path) => findRawColors(path, readFileSync(path, 'utf8'))),
  );
}
