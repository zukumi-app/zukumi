import { pluralForms } from '../apps/web/i18n/plural-forms.ts';
import { isVariant } from '../apps/web/i18n/inheritance.ts';
import { compareText } from './compare-text.ts';
import type { Term } from './translation-glossary.ts';
import { kindsOf, limitOf, type Places } from './translation-places.ts';
import type { TextsByKey } from '../apps/web/i18n/text-tree.ts';
import type { Unit } from './translation-units.ts';

export interface Context {
  readonly language: string;
  /** Texts whose length the layout is known to hold. */
  readonly second: TextsByKey;
  readonly places: Places;
  readonly terms: readonly Term[];
  /** The page with the texts agreed word by word. */
  readonly promises: string;
}

/** As much as one person or one request translates with care. */
const linesPerPart = 400;

/** The longest text for the place, or nothing if there is room. */
export function limitFor({ text, keys }: Unit, { second, places }: Context): number | null {
  const longest = (all: string) =>
    all.split(' | ').reduce((long, form) => (form.length > long.length ? form : long), '');
  const others = keys.map((key) => longest(second.get(key) ?? ''));
  return limitOf(longest(text), longest(others.join(' | ')), kindsOf(keys, places));
}

function hintOf(unit: Unit, context: Context): string {
  const { text, keys } = unit;
  const limit = limitFor(unit, context);
  const isPromise = context.promises.includes(
    `| ${text.replace(/^(.*) \| (.*)$/, 'One: $1. Several: $2')} |`,
  );
  return [
    `${keys[0] ?? ''}${keys.length > 1 ? ` +${String(keys.length - 1)}` : ''}`,
    ...kindsOf(keys, context.places),
    ...(limit === null ? [] : [`max ${String(limit)}`]),
    ...(text.includes('|') ? ['plural'] : []),
    ...(isPromise ? ['promise'] : []),
  ].join('; ');
}

/** Numbers that show when a language uses each of its forms. */
export function pluralExamples(language: string): string {
  const rules = new Intl.PluralRules(language);
  const numbers = [...Array.from({ length: 102 }, (_, index) => index), 1_000_000, 1.5];
  return pluralForms(language)
    .map((form) => {
      const examples = numbers.filter((number) => rules.select(number) === form).slice(0, 4);
      return `${form} (${examples.join(', ')})`;
    })
    .join(' | ');
}

function guideOf(language: string): string {
  return [
    `# English to ${language}. Words and form of address: apps/web/i18n/glossary/${language}.md`,
    '# Columns: number, English, where it stands, and the former translation if the English changed.',
    ...(isVariant(language)
      ? ['# The last column is what people see now. "=" for a translation keeps it.']
      : []),
    '# Answer with one line for each number: number, tab, translation. Nothing else.',
    '# A place that needs other words than the rest gets a line of its own: key, tab, translation.',
    '# Keep {placeholders}. "max" counts letters, Chinese and Japanese ones twofold.',
    '# "promise" is agreed word by word: neither more nor less than the English says.',
    `# Forms of "plural", separated by " | ": ${pluralExamples(language)}`,
  ].join('\n');
}

/** One line for each text, in files of a size that can be translated at once. */
export function exportParts(
  units: readonly Unit[],
  former: TextsByKey,
  context: Context,
): string[] {
  const lines = units.map((unit) => {
    if (/[\t\n]/.test(unit.text)) throw new Error(`"${unit.text}" does not fit into one line`);
    const before = unit.keys.map((key) => former.get(key)).find((text) => text !== undefined);
    return [String(unit.code), unit.text, hintOf(unit, context), before ?? []].flat().join('\t');
  });
  const count = Math.ceil(lines.length / linesPerPart);
  return Array.from({ length: count }, (_, index) => {
    const part = lines.slice(index * linesPerPart, (index + 1) * linesPerPart);
    return `${[guideOf(context.language), ...part].join('\n')}\n`;
  });
}

/** Writes out "=", which keeps what people see now: the text of the variant, or the one it inherits. */
export function keepShown(
  content: string,
  units: readonly Unit[],
  own: TextsByKey,
  inherited: TextsByKey,
): string {
  const keysOf = new Map(units.map(({ code, keys }) => [String(code), keys]));
  return content
    .split(/\r?\n/)
    .flatMap((line) => {
      const [name = '', text] = line.split('\t');
      if (text !== '=') return [line];
      return (keysOf.get(name) ?? [name]).map(
        (key) => `${key}\t${own.get(key) ?? inherited.get(key) ?? ''}`,
      );
    })
    .join('\n');
}

/** The texts of a language after an import. What equals the inherited text needs none of its own. */
export function mergeTexts(
  former: TextsByKey,
  translated: TextsByKey,
  inherited: TextsByKey,
): Map<string, string> {
  const merged = new Map([...former, ...translated]);
  return new Map([...merged].filter(([key, text]) => inherited.get(key) !== text));
}

interface Imported {
  readonly translated: TextsByKey;
  /** Codes of the texts that are complete with this import. */
  readonly finished: readonly number[];
  readonly findings: readonly string[];
}

/** Reads translations by number, or by key for a single place. */
export function readLines(content: string, units: readonly Unit[], language: string): Imported {
  const byName = new Map(
    units.flatMap((unit) => [
      [String(unit.code), unit] as const,
      ...unit.keys.map((key) => [key, unit] as const),
    ]),
  );
  const given = new Map<string, string>();
  const findings: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    if (line.trim() === '' || line.startsWith('#')) continue;
    const [name = '', text = '', ...others] = line.split('\t');
    const unit = byName.get(name);
    const problems = [
      ...(unit === undefined ? ['this number is unknown, or its English text has changed'] : []),
      ...(others.length > 0 ? ['more than number and translation'] : []),
      ...(given.has(name) ? ['given twice'] : []),
      ...compareText(name, unit?.text, text, language),
    ];
    findings.push(...problems.map((problem) => `${name}: ${problem}`));
    given.set(
      name,
      text
        .split('|')
        .map((form) => form.trim())
        .join(' | '),
    );
  }
  return { ...spread(given, units), findings };
}

function spread(
  given: ReadonlyMap<string, string>,
  units: readonly Unit[],
): Pick<Imported, 'translated' | 'finished'> {
  const translated = new Map<string, string>();
  const finished: number[] = [];
  for (const { code, keys } of units) {
    const everywhere = given.get(String(code));
    for (const key of keys) {
      const text = given.get(key) ?? everywhere;
      if (text !== undefined) translated.set(key, text);
    }
    if (keys.every((key) => translated.has(key))) finished.push(code);
  }
  return { translated, finished };
}
