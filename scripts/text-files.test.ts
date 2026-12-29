import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  cutTexts,
  filesOf,
  freshTexts,
  pseudoTexts,
  readTexts,
  type Texts,
} from '../apps/web/build/text-files.ts';
import { helpArea, laterAreas, startAreas } from '../apps/web/i18n/areas.ts';
import { languages } from '../apps/web/i18n/languages.ts';
import { without } from '../packages/model/src/typed-object.ts';

const areas = [...startAreas, ...laterAreas];
const help = { title: 'Help', guides: [{ title: 'Write', steps: ['One'] }] };
let [source, target] = ['', ''];

/** One text in each area, which names the area and the language. */
function textsIn(language: string): Texts {
  const tables = areas.map((area) => [area, { [area]: { title: `${area} ${language}` } }] as const);
  return { ...Object.fromEntries(tables), [helpArea]: help };
}

function cut(name: string): unknown {
  return JSON.parse(readFileSync(join(target, name), 'utf8'));
}

beforeEach(() => {
  source = mkdtempSync(join(tmpdir(), 'zukumi-texts-'));
  target = join(source, 'cut');
  for (const { code } of languages) {
    writeFileSync(join(source, `${code}.json`), JSON.stringify(textsIn(code)));
  }
});

afterEach(() => {
  rmSync(source, { recursive: true });
});

it('SPR-02 AK5: with one file per language should give browsers one for each area', () => {
  cutTexts(source, target);

  expect(cut('de/board.json')).toEqual({ board: { title: 'board de' } });
  expect(cut('en/common.json')).toEqual({ common: { title: 'common en' } });
  expect(cut('de/help.json')).toEqual(help);
});

it('SPR-06 AK2: with the texts cut should add the artificial language', () => {
  cutTexts(source, target);

  expect(cut('qps/board.json')).toEqual(pseudoTexts(textsIn('en'))['board']);
});

it('SPR-02 AK5: with the list of a language should name what loads later and nothing else', () => {
  const list = filesOf(textsIn('de')).get('index.js') ?? '';

  const named = [...list.matchAll(/(\w+): \(\) => import\('\.\/(\w+)\.json'\)/g)];

  expect(named.map(([, area]) => area)).toEqual(laterAreas);
  expect(named.map(([, , file]) => file)).toEqual(laterAreas);
});

it('SPR-01 AK5: with an area missing in a language should take the English one', () => {
  writeFileSync(join(source, 'de.json'), JSON.stringify(without(textsIn('de'), 'board')));

  cutTexts(source, target);

  expect(cut('de/board.json')).toEqual({ board: { title: 'board en' } });
  expect(cut('de/notes.json')).toEqual({ notes: { title: 'notes de' } });
});

it('SPR-01 AK2: with an area missing in the source should stop the build', () => {
  writeFileSync(join(source, 'en.json'), JSON.stringify(without(textsIn('en'), 'board')));

  expect(() => {
    cutTexts(source, target);
  }).toThrow('no texts for the area "board"');
});

it.each([
  ['a list', '[]'],
  ['a text on the first level', '{"title":"Board"}'],
])('with %s instead of areas should name the file', (_case, content) => {
  const path = join(source, 'de.json');
  writeFileSync(path, content);

  expect(() => readTexts(path)).toThrow(path);
});

it('with nothing changed should leave the files alone, so that nothing is built again', () => {
  cutTexts(source, target);
  const changedAt = (): bigint => statSync(join(target, 'de/board.json'), { bigint: true }).mtimeNs;
  const before = changedAt();

  cutTexts(source, target);

  expect(changedAt()).toBe(before);
});

it('with a text changed during development should cut it again', () => {
  cutTexts(source, target);
  const watcher = {
    add: vi.fn(),
    on: vi.fn<(event: 'change', tell: (path: string) => void) => void>(),
  };
  freshTexts(source, target).configureServer({ watcher });
  const path = join(source, 'de.json');
  writeFileSync(path, JSON.stringify({ ...textsIn('de'), board: { board: { title: 'Neu' } } }));

  watcher.on.mock.calls[0]?.[1](path);

  expect(watcher.add).toHaveBeenCalledWith(source);
  expect(cut('de/board.json')).toEqual({ board: { title: 'Neu' } });
});
