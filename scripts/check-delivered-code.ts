import { globSync, readFileSync } from 'node:fs';
import { report } from './report.ts';

// Installed with the component library, but without a known licence. These names are part of its
// attributes and styles, so they survive the build.
const unlicensed = /vaul/i;

/** Lists built files with code that must not be delivered. */
export function findUnlicensedCode(path: string, source: string): string[] {
  return unlicensed.test(source) ? [`${path} contains code of vaul-vue, which has no licence`] : [];
}

if (import.meta.main) {
  const files = globSync('apps/web/.output/public/**/*.{js,css,html}');
  if (files.length === 0) throw new Error('There is no build to check');
  report(
    'Delivered code',
    files.flatMap((path) => findUnlicensedCode(path, readFileSync(path, 'utf8'))),
  );
}
