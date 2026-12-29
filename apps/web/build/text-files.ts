import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { helpArea, laterAreas, startAreas } from '../i18n/areas.ts';
import { wholeTexts } from '../i18n/inheritance.ts';
import { languages, sourceLanguage } from '../i18n/languages.ts';
import { isMessageTree, pseudoLocale, pseudoLocalize } from '../i18n/pseudo-locale.ts';
import { textsByKey, treeOf } from '../i18n/text-tree.ts';

/** All texts of a language, by area. */
export type Texts = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

const tableAreas: readonly string[] = [...startAreas, ...laterAreas];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTexts(value: unknown): value is Texts {
  return isRecord(value) && Object.values(value).every(isRecord);
}

export function readTexts(path: string): Texts {
  const texts: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isTexts(texts)) throw new Error(`${path} has something else than areas on its first level`);
  return texts;
}

/** Names each file a page may ask for later, so that a page learns only those of its own language. */
const list = `export default {
${laterAreas.map((area) => `  ${area}: () => import('./${area}.json'),`).join('\n')}
};
`;

/** What the browser loads of a language, by the name of the file. */
export function filesOf(texts: Texts, areas = tableAreas): ReadonlyMap<string, string> {
  const files = new Map([['index.js', list]]);
  for (const area of areas) {
    const table = texts[area];
    if (table === undefined) throw new Error(`There are no texts for the area "${area}"`);
    files.set(`${area}.json`, JSON.stringify(table));
  }
  return files;
}

/** The same in the artificial language. The help is no table for it. */
export function pseudoTexts(source: Texts): Texts {
  return Object.fromEntries(
    tableAreas.map((area) => {
      const table = source[area];
      if (!isMessageTree(table))
        throw new Error(`The area "${area}" has something else than texts`);
      return [area, pseudoLocalize(table)];
    }),
  );
}

/** `null` if there is no such file yet. */
function contentOf(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}

/** The texts of a language, with those it lacks from the languages it inherits from. */
function completeTexts(code: string, read: (language: string) => Texts): Texts {
  const texts = wholeTexts(code, (one) => textsByKey(read(one)));
  const whole = treeOf(read(sourceLanguage), texts);
  if (!isTexts(whole)) throw new Error(`${code} has something else than areas on its first level`);
  return whole;
}

/** Leaves alone what is the same, so that nothing is built again for it. */
function writeChanged(path: string, content: string): void {
  if (contentOf(path) === content) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/**
 * People find all texts of a language in one file. A page needs only some areas, so the build cuts
 * each file into one per area.
 */
export function cutTexts(source: string, target: string): void {
  const read = (language: string): Texts => readTexts(`${source}/${language}.json`);
  const write = (language: string, files: ReadonlyMap<string, string>): void => {
    for (const [name, content] of files) writeChanged(`${target}/${language}/${name}`, content);
  };
  for (const { code } of languages) {
    write(code, filesOf(completeTexts(code, read), [...tableAreas, helpArea]));
  }
  write(pseudoLocale, filesOf(pseudoTexts(read(sourceLanguage))));
}

/** The development server, as far as it matters here. */
interface Server {
  readonly watcher: {
    add: (path: string) => unknown;
    on: (event: 'change', listener: (path: string) => void) => unknown;
  };
}

/** Cuts the texts again while somebody works on them. */
export function freshTexts(
  source: string,
  target: string,
): { readonly name: string; configureServer: (server: Server) => void } {
  return {
    name: 'fresh-texts',
    configureServer: ({ watcher }) => {
      watcher.add(source);
      watcher.on('change', (path) => {
        if (path.startsWith(source)) cutTexts(source, target);
      });
    },
  };
}
