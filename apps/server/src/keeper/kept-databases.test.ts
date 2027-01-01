import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { columnsWithoutPictures } from './content-columns.ts';
import { personColumns } from './person-columns.ts';

const script = readFileSync(new URL('../../../../deploy/zukumi', import.meta.url), 'utf8');

/** Tables whose names or columns speak of mail or of secrets for signing in. */
const telling = /mail|token|_hash$/;

/** They speak of it as well, and a kept database would be worth nothing without them. */
const needed = new Map([
  ['account', 'Says whom the boards belong to.'],
  ['organization', 'Says who may become the first owner.'],
  [
    'share_link',
    'Opens a board only on a running server, and an owner has to see what was shared.',
  ],
]);

it('VWC-04: with a database kept by a recovery should empty every table about mail and sign-ins', () => {
  const columns = [
    ...Object.keys(personColumns),
    ...Object.entries(columnsWithoutPictures).flatMap(([table, names]) =>
      names.map((name) => `${table}.${name}`),
    ),
  ];
  const [, emptied = ''] = /^empty_kept=[^{]*\{([\w,]+)\}/m.exec(script) ?? [];

  const found = columns
    .filter((column) => telling.test(column))
    .map((column) => column.split('.')[0]);

  // A missing name is a new table. Add it to the script or give a reason above.
  expect(new Set(emptied.split(','))).toEqual(
    new Set(found.filter((table = '') => !needed.has(table))),
  );
});
