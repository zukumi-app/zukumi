import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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

interface InstalledPackage {
  readonly name: string;
  readonly versions: readonly string[];
}

const isVersionList = listOf(isText);
const isInstalledList = recordOf(
  listOf(
    (entry): entry is InstalledPackage =>
      isRecord(entry) && isText(entry['name']) && isVersionList(entry['versions']),
  ),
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

/** Lists packages in the notices with a version that is not installed. */
export function findOldNotices(notices: string, installed: readonly InstalledPackage[]): string[] {
  const versionsOf = new Map(installed.map(({ name, versions }) => [name, versions]));
  const named = notices.matchAll(/(@?[\w./-]+)(?:`? | +\| )(\d+\.\d+\.\d+(?:, \d+\.\d+\.\d+)*)/g);
  return [...named].flatMap(([, name = '', versions = '']) =>
    versions
      .split(', ')
      .filter((version) => versionsOf.get(name)?.includes(version) !== true)
      .map((version) => `THIRD_PARTY_NOTICES.md names ${name} ${version}, which is not installed`),
  );
}

if (import.meta.main) {
  const output = execFileSync('pnpm', ['--recursive', 'licenses', 'list', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const licenses = parseJson(output, isInstalledList, 'The list of licences');
  const notices = readFileSync('THIRD_PARTY_NOTICES.md', 'utf8');
  report('Licences', [
    ...findForbiddenLicenses(licenses),
    ...findOldNotices(notices, Object.values(licenses).flat()),
  ]);
}
