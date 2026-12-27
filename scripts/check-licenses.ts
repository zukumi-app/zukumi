import { execFileSync } from 'node:child_process';
import { report } from './report.ts';

const allowed = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'OFL-1.1']);

// Reasons and conditions are part of the architecture documentation.
const exceptions: Readonly<Record<string, RegExp>> = {
  'BlueOak-1.0.0':
    /^(@isaacs\/nonrecursive-glob-match|glob|graceful-fs|lru-cache|minimatch|minipass|path-scurry|tar)$/,
  'MPL-2.0': /^(@axe-core\/playwright|axe-core|lightningcss(-.+)?)$/,
  'LGPL-3.0-or-later': /^@img\/sharp-/,
  'CC0-1.0': /^(@speed-highlight\/core|mdn-data)$/,
  '0BSD': /^tslib$/,
  'Python-2.0': /^argparse$/,
  'CC-BY-4.0': /^caniuse-lite$/,
  Unknown: /^(tosource|vaul-vue)$/,
};

export type LicenseList = Readonly<Record<string, readonly { readonly name: string }[]>>;

/** Lists packages whose licence is neither allowed nor a named exception. */
export function findForbiddenLicenses(licenses: LicenseList): string[] {
  return Object.entries(licenses).flatMap(([license, packages]) =>
    isAllowed(license)
      ? []
      : packages
          .filter(({ name }) => exceptions[license]?.test(name) !== true)
          .map(({ name }) => `${name} has the licence "${license}"`),
  );
}

/** For a choice of licences, one allowed option is enough. */
function isAllowed(license: string): boolean {
  return license
    .replaceAll(/[()]/g, '')
    .split(' OR ')
    .some((option) => allowed.has(option));
}

if (import.meta.main) {
  const output = execFileSync('pnpm', ['--recursive', 'licenses', 'list', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  report('Licences', findForbiddenLicenses(JSON.parse(output) as LicenseList));
}
