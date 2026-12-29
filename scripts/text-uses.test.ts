import { expect, it } from 'vitest';
import { findMisfits } from './text-uses.ts';

const texts = new Map([
  ['common.close', 'Close'],
  ['people.joined', '{name} is here'],
  ['people.left', '{name} has left'],
  ['people.count', 'One person | {count} people'],
  ['role.owner', 'Owner'],
]);

it.each([
  ['a text without values', "text('common.close')"],
  ['a value for its place', "text('people.joined', { name })"],
  ['a count for a plural', "text('people.count', { count: all.length })"],
  ['two texts to choose from', "text(isHere ? 'people.joined' : 'common.close', { name: 'Mira' })"],
  ['a key put together', `text(\`role.\${role}\`)`],
  ['a key in a variable', 'text(label)'],
  ['values from elsewhere', "text('people.joined', values)"],
  ['the function of something else', "context.setText('no.such')"],
  ['a template', `<p :title="text('people.joined', { name })">{{ text('common.close') }}</p>`],
])('SPR-01 AK2: with %s should find nothing', (_case, source) => {
  expect(findMisfits({ 'a.vue': source }, texts)).toEqual([]);
});

it.each([
  ['an unknown text', "text('common.open')", 'uses the unknown text "common.open"'],
  [
    'an unknown beginning',
    `text(\`right.\${right}\`)`,
    String.raw`uses the unknown text "^right\.\w+$"`,
  ],
  ['no value', "text('people.joined')", 'gives "people.joined" too few values'],
  ['no count for a plural', "text('people.count')", 'gives "people.count" too few values'],
  [
    'a value too much',
    "text('common.close', { name })",
    'gives "name" to "common.close", which has no place for it',
  ],
  [
    'a wrong text in a template',
    `<b>{{ text(isHere ? 'common.close' : 'people.gone') }}</b>`,
    'uses the unknown text "people.gone"',
  ],
])('SPR-01 AK2: with %s should name the place', (_case, source, finding) => {
  expect(findMisfits({ 'a.vue': source }, texts)).toEqual([`a.vue ${finding}`]);
});
