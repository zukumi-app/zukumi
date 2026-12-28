import { expect, it } from 'vitest';
import { findForbiddenLicenses } from './check-licenses.ts';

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
