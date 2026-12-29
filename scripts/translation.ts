import { existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import {
  inheritedTexts,
  heritageOf,
  isVariant,
  knownCodes,
  wholeTexts,
} from '../apps/web/i18n/inheritance.ts';
import { sourceLanguage } from '../apps/web/i18n/languages.ts';
import { textsByKey, treeOf, type TextsByKey } from '../apps/web/i18n/text-tree.ts';
import { isNumber, listOf, parseJson } from './json.ts';
import { report } from './report.ts';
import { exportParts, keepShown, mergeTexts, readLines } from './translation-exchange.ts';
import { findTranslationFindings } from './translation-findings.ts';
import { readTerms } from './translation-glossary.ts';
import { placesOf } from './translation-places.ts';
import { isCurrent, unitsOf, type Progress } from './translation-units.ts';

/** Written together with the source, so it shows where the same words mean different things. */
const secondLanguage = 'de';

const web = fileURLToPath(new URL('../apps/web', import.meta.url));
const read = (path: string): string => readFileSync(`${web}/${path}`, 'utf8');
const readIfThere = (path: string): string | null =>
  existsSync(`${web}/${path}`) ? read(path) : null;
const textFile = (language: string): string => `i18n/locales/${language}.json`;
const codeFile = (language: string): string => `i18n/translated/${language}.json`;

function ownTextsOf(language: string): TextsByKey {
  return textsByKey(JSON.parse(readIfThere(textFile(language)) ?? '{}'));
}

/** What a variant has without texts of its own. */
function inheritedBy(language: string): TextsByKey {
  const line = isVariant(language) ? heritageOf(language) : [];
  return inheritedTexts(line.map((code) => ({ code, texts: ownTextsOf(code) })));
}

function progressOf(language: string): Progress {
  const codes = readIfThere(codeFile(language));
  // In a variant, a text can also be right because somebody has decided to inherit it.
  const texts = isVariant(language) ? wholeTexts(language, ownTextsOf) : ownTextsOf(language);
  const known = codes === null ? [] : parseJson(codes, listOf(isNumber), codeFile(language));
  return { texts, codes: codes === null && !isVariant(language) ? null : new Set(known) };
}

const sourceTree: unknown = JSON.parse(read(textFile(sourceLanguage)));
const source = textsByKey(sourceTree);
const second = progressOf(secondLanguage).texts;
const units = unitsOf(source, second);

function readContext(language: string) {
  const components = globSync('app/**/*.vue', { cwd: web }).map(read);
  return {
    language,
    second,
    places: placesOf(components),
    terms: readTerms(readIfThere(`i18n/glossary/${language}.md`) ?? ''),
    promises: read('i18n/key-texts.md'),
  };
}

function exportTexts(language: string): void {
  const progress = progressOf(language);
  const open = units.filter((unit) => !isCurrent(unit, progress));
  const parts = exportParts(open, progress.texts, readContext(language));
  const directory = `${web}/.data/translation/${language}`;
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  for (const [index, part] of parts.entries()) {
    const path = `${directory}/${String(index + 1)}.txt`;
    writeFileSync(path, part);
    process.stdout.write(`${path}: ${String(Buffer.byteLength(part))} bytes\n`);
  }
  process.stdout.write(`${String(open.length)} of ${String(units.length)} texts to translate\n`);
}

async function writeJson(path: string, value: unknown): Promise<void> {
  const options = await resolveConfig(`${web}/${path}`);
  const content = await format(JSON.stringify(value, null, 2), { ...options, parser: 'json' });
  mkdirSync(`${web}/i18n/translated`, { recursive: true });
  writeFileSync(`${web}/${path}`, content);
}

/** Takes over all lines or, if one of them is wrong, none. */
async function importTexts(language: string, paths: readonly string[]): Promise<void> {
  if (paths.length === 0) throw new Error('Name the files with the translations');
  const { texts, codes } = progressOf(language);
  const inherited = inheritedBy(language);
  const lines = keepShown(
    paths.map((path) => readFileSync(path, 'utf8')).join('\n'),
    units,
    texts,
    inherited,
  );
  const { translated, finished, findings } = readLines(lines, units, language);
  if (findings.length === 0) {
    const all = new Map(
      [...mergeTexts(texts, translated, inherited)].filter(([key]) => source.has(key)),
    );
    const current = new Set(units.map(({ code }) => code));
    const known = new Set([...(codes ?? []), ...finished].filter((code) => current.has(code)));
    await writeJson(textFile(language), treeOf(sourceTree, all) ?? {});
    await writeJson(
      codeFile(language),
      [...known].sort((a, b) => a - b),
    );
    process.stdout.write(`${String(finished.length)} texts taken over\n`);
  }
  report(`Import of ${language}`, findings);
}

function checkTexts(language: string): void {
  const { findings, sameAsSource } = findTranslationFindings(
    source,
    units,
    progressOf(language),
    readContext(language),
  );
  if (sameAsSource.length > 0) {
    process.stdout.write(`Same as in English, please confirm: ${sameAsSource.join(', ')}\n`);
  }
  report(`Texts in ${language}`, findings);
}

if (import.meta.main) {
  const [command, language = '', ...paths] = process.argv.slice(2);
  if (language === sourceLanguage || !knownCodes.includes(language)) {
    throw new Error(`Name a language to translate into: ${knownCodes.slice(1).join(', ')}`);
  }
  if (command === 'export') exportTexts(language);
  else if (command === 'import') await importTexts(language, paths);
  else if (command === 'check') checkTexts(language);
  else throw new Error('Use export <language>, import <language> <files> or check <language>');
}
