import { globSync, readFileSync } from 'node:fs';
import { findCodeBeforeLock } from './plugin-lock.ts';
import { report } from './report.ts';

// Installed with the component library, but without a known licence. These names are part of its
// attributes and styles, so they survive the build.
const unlicensed = /vaul/i;
/** In everything that the hostile plugin of the browser tests asks for. */
export const hostileMark = 'hostile-plugin';

/** Lists built files with code that must not be delivered. */
export function findUnlicensedCode(path: string, source: string): string[] {
  return unlicensed.test(source) ? [`${path} contains code of vaul-vue, which has no licence`] : [];
}

/** Lists built files with the plugin that only exists to attack Zukumi in tests. */
export function findHostilePlugin(path: string, source: string): string[] {
  return source.includes(hostileMark) ? [`${path} contains the hostile plugin of the tests`] : [];
}

if (import.meta.main) {
  const files = globSync('apps/web/.output/public/**/*.{js,css,html}');
  if (files.length === 0) throw new Error('There is no build to check');
  const workers = files.filter((path) => path.includes('/plugins.worker-'));
  if (workers.length === 0) throw new Error('The build has no worker for plugins');
  report('Delivered code', [
    ...workers.flatMap((path) => findCodeBeforeLock(path, readFileSync(path, 'utf8'))),
    ...files.flatMap((path) => {
      const source = readFileSync(path, 'utf8');
      return [...findUnlicensedCode(path, source), ...findHostilePlugin(path, source)];
    }),
  ]);
}
