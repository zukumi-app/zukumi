import { execFileSync } from 'node:child_process';
import { isRecord, isText, listOf, parseJson, recordOf } from './json.ts';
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

const isLicenseList = recordOf(
  listOf((entry): entry is { readonly name: string } => isRecord(entry) && isText(entry['name'])),
);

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

/** For a choice of licences, one allowed option is enough. Of licences that apply together, all count. */
function isAllowed(license: string): boolean {
  const innermost = /\(([^()]*)\)/;
  let flat = license;
  while (innermost.test(flat)) {
    flat = flat.replace(innermost, (_, part: string) => (isAllowed(part) ? 'MIT' : 'forbidden'));
  }
  return flat
    .split(' OR ')
    .some((option) => option.split(' AND ').every((each) => allowed.has(each.trim())));
}

if (import.meta.main) {
  const output = execFileSync('pnpm', ['--recursive', 'licenses', 'list', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  report(
    'Licences',
    findForbiddenLicenses(parseJson(output, isLicenseList, 'The list of licences')),
  );
}
