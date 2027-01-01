import { globSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTexts } from '../apps/web/build/text-files.ts';
import { helpArea, laterAreas, startAreas } from '../apps/web/i18n/areas.ts';
import { languages as offered, sourceLanguage } from '../apps/web/i18n/languages.ts';
import {
  heritageOf,
  inheritedTexts,
  isVariant,
  knownCodes,
  wholeTexts,
} from '../apps/web/i18n/inheritance.ts';
import { textsByKey, type TextsByKey } from '../apps/web/i18n/text-tree.ts';
import { compareText } from './compare-text.ts';
import { findDeviationFaults, findStraySpellings, findUntranslated } from './language-findings.ts';
import { listOf, isText, parseJson, recordOf } from './json.ts';
import { report } from './report.ts';
import { findMisfits } from './text-uses.ts';
import { without } from '../packages/model/src/typed-object.ts';

type Messages = Readonly<Record<string, unknown>>;

/** Checks the names in the source table, which all other tables have to follow. */
export function findUnclearNames(source: Messages): string[] {
  return [...flatten(source)].flatMap(([key, text]) => [
    ...(/^[a-z]\w*(\.[a-z]\w*)+$/.test(key)
      ? []
      : [`key "${key}" does not name place and meaning`]),
    ...(/\{\s*(\d|\})/.test(String(text)) ? [`placeholder without a name in "${key}"`] : []),
  ]);
}

/** Lists areas a language lacks, and further ones that no page would ever load. */
export function findAreaGaps(
  areas: readonly string[],
  texts: Readonly<Record<string, unknown>>,
  language: string,
): string[] {
  const found = Object.keys(texts);
  return [
    ...areas.filter((area) => !found.includes(area)).map((area) => `missing area "${area}"`),
    ...found.filter((area) => !areas.includes(area)).map((area) => `surplus area "${area}"`),
  ].map((finding) => `${language}: ${finding}`);
}

/** Compares a table with the source table: keys, placeholders and plural forms. */
export function findTranslationGaps(source: Messages, table: Messages, language: string): string[] {
  const expected = flatten(source);
  const actual = flatten(table);
  return [
    ...[...expected.keys()].filter((key) => !actual.has(key)).map((key) => `missing key "${key}"`),
    ...[...actual.keys()].filter((key) => !expected.has(key)).map((key) => `surplus key "${key}"`),
    ...[...actual].flatMap(([key, text]) => compareText(key, expected.get(key), text, language)),
  ].map((finding) => `${language}: ${finding}`);
}

function flatten(messages: object, prefix = ''): Map<string, unknown> {
  return new Map(
    Object.entries(messages).flatMap(([key, value]: [string, unknown]) =>
      typeof value === 'object' && value !== null
        ? [...flatten(value, `${prefix}${key}.`)]
        : [[`${prefix}${key}`, value] as const],
    ),
  );
}

/** Lists keys that appear in more than one table, where the later one would silently win. */
export function findRepeatedKeys(tables: Readonly<Record<string, Messages>>): string[] {
  const owners = new Map<string, string>();
  return Object.entries(tables).flatMap(([area, table]) =>
    [...flatten(table).keys()].flatMap((key) => {
      const owner = owners.get(key);
      owners.set(key, area);
      return owner === undefined ? [] : [`key "${key}" is in "${owner}" and in "${area}"`];
    }),
  );
}

/** Lists places that name a language. A further one would need a change of code there. */
export function findFixedLanguages(
  sources: Readonly<Record<string, string>>,
  translations: readonly string[],
): string[] {
  const named = new RegExp(`['"\`/](${translations.join('|')})(?=['"\`/.]|-[A-Z]{2}\\b)`, 'g');
  return Object.entries(sources).flatMap(([path, source]) =>
    [...source.matchAll(named)].map(([, code = '']) => `${path} names the language "${code}"`),
  );
}

interface Import {
  readonly path: string;
  readonly areas: readonly string[];
}

/**
 * Follows the imports from every page and lists texts that are used where their table is not loaded.
 * Paths are relative to the app.
 */
export function findUnloadedTexts(
  sources: Readonly<Record<string, string>>,
  tables: Readonly<Record<string, Messages>>,
): string[] {
  const areaOfKey = new Map(
    Object.entries(tables).flatMap(([area, table]) =>
      [...flatten(table).keys()].map((key) => [key, area] as const),
    ),
  );
  const findings = new Set<string>();
  const seen = new Set<string>();

  function visit(path: string, before: ReadonlySet<string>): void {
    const source = sources[path];
    if (source === undefined) return;
    const loaded = new Set([...before, ...areasOfPage(source)]);
    const visited = `${path} ${[...loaded].sort().join()}`;
    if (seen.has(visited)) return;
    seen.add(visited);
    for (const key of usedKeys(source, areaOfKey)) {
      const area = areaOfKey.get(key) ?? '';
      if (!loaded.has(area)) findings.add(`${path} uses "${key}" without loading "${area}"`);
    }
    for (const { path: target, areas } of importsOf(path, source, sources)) {
      visit(target, new Set([...loaded, ...areas]));
    }
  }

  for (const path of Object.keys(sources)) {
    if (/^(pages|middleware|plugins)\/|^(app|error)\.vue$/.test(path))
      visit(path, new Set(startAreas));
  }
  return [...findings];
}

/** What a page declares to need, right away and later. */
function areasOfPage(source: string): string[] {
  const meta = /definePageMeta\(\{([^}]*)/.exec(source)?.[1] ?? '';
  return [...meta.matchAll(/\b(?:areas|laterAreas): \[([^\]]*)\]/g)].flatMap(([, names]) =>
    namesIn(names),
  );
}

/** Also finds the keys behind a template such as `role.${name}`. */
function usedKeys(source: string, known: ReadonlyMap<string, string>): string[] {
  const whole = [...source.matchAll(/['"`]([a-z]\w*(?:\.\w+)+)['"`]/g)].flatMap(([, key = '']) =>
    known.has(key) ? [key] : [],
  );
  const beginnings = [...source.matchAll(/`([a-z]\w*\.(?:\w+\.)*\w*)\$\{/g)].map(
    ([, start = '']) => start,
  );
  return [
    ...whole,
    ...beginnings.flatMap((start) => [...known.keys()].filter((key) => key.startsWith(start))),
  ];
}

function importsOf(
  from: string,
  source: string,
  sources: Readonly<Record<string, string>>,
): Import[] {
  const resolve = (specifier: string) => {
    const path = specifier.startsWith('~/')
      ? specifier.slice(2)
      : posix.join(posix.dirname(from), specifier);
    return [path, `${path}.ts`].find((candidate) => candidate in sources) ?? '';
  };
  const withTexts = [
    ...source.matchAll(/withTexts\(\s*\[([^\]]*)\],\s*\(\) =>\s*import\('([^']+)'\)/g),
  ].map(([, areas, specifier = '']) => ({ path: resolve(specifier), areas: namesIn(areas) }));
  const others = [...source.matchAll(/(?:from |import\(|import )'([~.][^']*)'/g)]
    .map(([, specifier = '']) => ({ path: resolve(specifier), areas: [] }))
    .filter(({ path }) => !withTexts.some((part) => part.path === path));
  // The framework imports these by name.
  const automatic = [...source.matchAll(/\b(use[A-Z]\w*)\(/g)].map(([, name = '']) => ({
    path: `composables/${name}.ts`,
    areas: [],
  }));
  return [...withTexts, ...others, ...automatic];
}

function namesIn(list = ''): string[] {
  return [...list.matchAll(/'(\w+)'/g)].map(([, name = '']) => name);
}

const web = new URL('../apps/web/', import.meta.url);

const areas = [...startAreas, ...laterAreas, helpArea];

function ownTextsOf(language: string): Readonly<Record<string, Messages>> {
  return readTexts(fileURLToPath(new URL(`i18n/locales/${language}.json`, web)));
}

/** Offered, or a language that an offered one inherits from. */
const needed = new Set<string>(offered.flatMap(({ code }) => [code, ...heritageOf(code)]));

/** Looks at a language by its part: complete, being translated, or one that only names deviations. */
function findLanguageFaults(
  code: string,
  same: Readonly<Record<string, readonly string[]>>,
): string[] {
  const textsOf = (one: string): TextsByKey => textsByKey(ownTextsOf(one));
  const source = textsOf(sourceLanguage);
  if (isVariant(code)) {
    const inherited = inheritedTexts(
      heritageOf(code).map((one) => ({ code: one, texts: textsOf(one) })),
    );
    return findDeviationFaults(source, inherited, { code, texts: textsOf(code) });
  }
  // While it is being translated, only what is there can be wrong.
  const isNeeded = needed.has(code);
  const table = isNeeded ? textsOf(code) : wholeTexts(code, textsOf);
  const allowed = [...(same['all'] ?? []), ...(same[code] ?? [])];
  return [
    ...(isNeeded ? findAreaGaps(areas, ownTextsOf(code), code) : []),
    ...findTranslationGaps(Object.fromEntries(source), Object.fromEntries(table), code),
    ...(code === sourceLanguage ? [] : findUntranslated(source, textsOf(code), allowed)).map(
      (finding) => `${code}: ${finding}`,
    ),
  ];
}

if (import.meta.main) {
  // Its lists have numbers for names, and no page looks up its keys.
  const tables = without(ownTextsOf(sourceLanguage), helpArea);
  const sources = Object.fromEntries(
    globSync('**/*.{ts,vue}', { cwd: new URL('app/', web) })
      .filter((path) => !path.endsWith('.test.ts'))
      .map((path) => [path, readFileSync(new URL(`app/${path}`, web), 'utf8')]),
  );
  const same = parseJson(
    readFileSync(new URL('i18n/same-texts.json', web), 'utf8'),
    recordOf(listOf(isText)),
    'The list of texts that stay the same',
  );
  report('Translations', [
    ...Object.values(tables).flatMap(findUnclearNames),
    ...findRepeatedKeys(tables),
    ...findStraySpellings(textsByKey(ownTextsOf(sourceLanguage))),
    ...knownCodes.flatMap((code) => findLanguageFaults(code, same)),
    ...findUnloadedTexts(sources, tables),
    ...findMisfits(
      sources,
      new Map(Object.values(tables).flatMap((table) => [...textsByKey(table)])),
    ),
    ...findFixedLanguages(
      sources,
      knownCodes.filter((code) => code !== sourceLanguage),
    ),
  ]);
}
