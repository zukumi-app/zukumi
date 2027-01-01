import type { TextsByKey } from '../apps/web/i18n/text-tree.ts';
import { pluralForms } from '../apps/web/i18n/plural-forms.ts';
import { compareText } from './compare-text.ts';
import { hasWords } from './language-findings.ts';
import { limitFor, type Context } from './translation-exchange.ts';
import { findMissingTerms } from './translation-glossary.ts';
import { isCurrent, type Progress, type Unit } from './translation-units.ts';
import { findSlips, visibleLength } from './translation-writing.ts';

interface Findings {
  readonly findings: readonly string[];
  /** Can be right, as with names, so a person has to look at them. */
  readonly sameAsSource: readonly string[];
}

/** Compares all texts of a language with the source and with the rules of the language. */
export function findTranslationFindings(
  source: TextsByKey,
  units: readonly Unit[],
  progress: Progress,
  context: Context,
): Findings {
  const { texts } = progress;
  const isMissing = ({ keys }: Unit): boolean => keys.some((key) => !texts.has(key));
  const missing = units.filter(isMissing).length;
  const surplus = [...texts.keys()].filter((key) => !source.has(key));
  return {
    findings: [
      ...surplus.map((key) => `${key}: surplus`),
      ...(missing === 0 ? [] : [`${String(missing)} texts are missing, an export lists them`]),
      ...units
        .filter((unit) => !isMissing(unit))
        .flatMap((unit) => findInUnit(unit, progress, context)),
    ],
    sameAsSource: units
      .filter(({ text, keys }) => hasWords(text) && texts.get(keys[0] ?? '') === text)
      .map(({ text }) => `"${text}"`),
  };
}

function findInUnit(unit: Unit, progress: Progress, context: Context): string[] {
  const { keys } = unit;
  const outdated = isCurrent(unit, progress)
    ? []
    : [`${keys[0] ?? ''}: the English text has changed`];
  const byText = new Map(
    keys.map((key) => [progress.texts.get(key) ?? '', key] as const).toReversed(),
  );
  return [
    ...outdated,
    ...[...byText].flatMap(([text, key]) =>
      findInText(unit, text, context).map((finding) => `${key}: ${finding} – ${text}`),
    ),
  ];
}

/** Names of keys and paper stay as they are, and search words come in any spelling people type. */
const freeWords = /\.(?:keys|papers|words|commandWords|keywords)(?:\.|$)/;

function findInText(unit: Unit, text: string, context: Context): string[] {
  const { language, terms } = context;
  const gaps = compareText(unit.keys[0] ?? '', unit.text, text, language);
  // Without the right forms, there is nothing to compare further.
  if (gaps.length > 0) return gaps;
  const isFree = unit.keys.every((key) => freeWords.test(key));
  const limit = limitFor(unit, context);
  const forms = text.split(' | ');
  const last = unit.text.split(' | ').at(-1) ?? '';
  const zero = forms.length === 1 ? -1 : pluralForms(language).indexOf('zero');
  return [
    ...new Set(
      isFree
        ? []
        : forms.flatMap((form, index) => findSlips(index === zero ? null : last, form, language)),
    ),
    ...forms
      .filter((form) => limit !== null && visibleLength(form) > limit)
      .map(
        (form) => `${String(visibleLength(form))} letters, but there is room for ${String(limit)}`,
      ),
    ...findMissingTerms(unit.text, text, terms),
  ];
}
