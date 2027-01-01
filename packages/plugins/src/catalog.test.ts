import { readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { catalog } from './catalog.ts';

it('should offer every plugin that has a folder', () => {
  const folders = readdirSync(import.meta.dirname, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name);

  expect(Object.keys(catalog)).toEqual(folders);
});

it.each(Object.entries(catalog))(
  '%s should have all its texts in the same languages',
  (_name, texts) => {
    const languages = Object.keys(texts.name);

    expect(languages).toContain('en');
    expect(Object.keys(texts.description)).toEqual(languages);
    expect(Object.keys(texts.reach)).toEqual(languages);
  },
);
