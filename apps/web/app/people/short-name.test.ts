import { expect, it } from 'vitest';
import { shortName } from './short-name';

it.each([
  ['a name of its own', 'Aylin Torun', ['Jonas Perlich'], 'Aylin'],
  ['the same person among the others', 'Aylin Torun', ['Aylin Torun'], 'Aylin'],
  ['somebody with the same first name', 'Aylin Torun', ['Aylin Berg'], 'Aylin T.'],
  ['the same first name and the same initial', 'Aylin Torun', ['Aylin Tamm'], 'Aylin Torun'],
  ['several first names', 'Eva Maria Lind', ['Eva Berg'], 'Eva L.'],
  ['a single word that somebody else begins with', 'Aylin', ['Aylin Berg'], 'Aylin'],
])('NOT-08 AK4: with %s should shorten it so that nobody is mistaken', (_, name, others, short) => {
  expect(shortName(name, others)).toBe(short);
});
