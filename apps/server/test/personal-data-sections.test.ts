import { afterAll, beforeAll, expect, it } from 'vitest';
import { personalDataSections } from '../src/administration/personal-data.ts';
import type { VisibleBoards } from '../src/administration/personal-data-rows.ts';
import { sectionsAboutPerson } from './support/sections-about-person.ts';
import { sectionsByPerson } from './support/sections-by-person.ts';
import {
  closed,
  database,
  foreignWords,
  other,
  person,
  seal,
  setUp,
  tearDown,
} from './support/stored-person.ts';

const sections = { ...sectionsAboutPerson, ...sectionsByPerson };

beforeAll(setUp);

afterAll(tearDown);

it('VWC-04 AK2: with a new section in the file should say here what it contains', () => {
  expect(Object.keys(sections)).toEqual(personalDataSections.map(({ name }) => name));
});

it('VWC-04 AK2: with everything stored about two people should give each section of one, complete and without the other', async () => {
  for (const { fill } of Object.values(sections)) {
    await fill?.(person);
    await fill?.(other);
  }

  // The rule for rights has tests of its own.
  const isVisible: VisibleBoards = (query) => query('board.id', '<>', closed);
  const file: Record<string, unknown> = {};
  for (const section of personalDataSections) {
    file[section.name] = await section.read(database, person, isVisible, seal);
  }

  expect(file).toEqual(
    Object.fromEntries(Object.entries(sections).map(([name, { expected }]) => [name, expected()])),
  );
  expect(JSON.stringify(file)).not.toMatch(new RegExp(`${other}|${foreignWords}|Somebody Else`));
});
