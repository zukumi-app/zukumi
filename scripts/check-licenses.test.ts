import { expect, it } from 'vitest';
import { findForbiddenLicenses, findOldNotices } from './check-licenses.ts';

it.each([
  'GPL-3.0-only',
  'LGPL-3.0-or-later',
  'Unknown',
  'MIT AND GPL-2.0',
  'BlueOak-1.0.0',
  '(MIT OR Apache-2.0) AND GPL-3.0-only',
])('with an unnamed package under "%s" should report it', (license) => {
  const findings = findForbiddenLicenses({ [license]: [{ name: 'example' }] });

  expect(findings).toEqual([`example has the licence "${license}"`]);
});

it.each([
  ['MIT', 'example'],
  ['(BSD-3-Clause OR GPL-2.0)', 'example'],
  ['MIT OR (Apache-2.0 AND GPL-3.0-only)', 'example'],
  ['0BSD', 'tslib'],
  ['LGPL-3.0-or-later', '@img/sharp-libvips-linux-x64'],
])('with the licence "%s" for %s should report nothing', (license, name) => {
  expect(findForbiddenLicenses({ [license]: [{ name }] })).toEqual([]);
});

const installed = [
  { name: '@scope/part', versions: ['1.2.3'] },
  { name: 'drawing', versions: ['1.0.0', '2.0.0'] },
];

it.each(['| @scope/part | 1.2.3 | MIT |', '**MIT:** @scope/part 1.2.3 · drawing 1.0.0, 2.0.0'])(
  'with installed versions in the notices "%s" should report nothing',
  (notices) => {
    expect(findOldNotices(notices, installed)).toEqual([]);
  },
);

it.each([
  ['| @scope/part | 1.2.2 | MIT |', '@scope/part 1.2.2'],
  ['**MIT:** drawing 1.0.0, 1.9.0', 'drawing 1.9.0'],
  ['loads `gone` 3.0.0', 'gone 3.0.0'],
])('with the notices "%s" should report the version that is not installed', (notices, old) => {
  expect(findOldNotices(notices, installed)).toEqual([
    `THIRD_PARTY_NOTICES.md names ${old}, which is not installed`,
  ]);
});
