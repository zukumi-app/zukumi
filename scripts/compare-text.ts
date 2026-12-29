import { pluralForms } from '../apps/web/i18n/plural-forms.ts';
import { compareText as compareNames } from '../packages/model/src/kinds/definition.ts';

/** Compares one text with its source: placeholders and plural forms. */
export function compareText(
  key: string,
  source: unknown,
  text: unknown,
  language: string,
): string[] {
  if (typeof source !== 'string') return [];
  if (typeof text !== 'string' || text.trim() === '') return [`empty text "${key}"`];
  const findings: string[] = [];
  if (text.includes('|') && text.split('|').some((form) => form.trim() === '')) {
    findings.push(`empty plural form in "${key}"`);
  }
  if (text !== text.trim()) findings.push(`part of a sentence in "${key}"`);
  if (placeholders(source) !== placeholders(text)) {
    findings.push(`different placeholders in "${key}"`);
  }
  const isPlural = source.includes('|');
  const forms = pluralForms(language).length;
  if (text.split('|').length !== (isPlural ? forms : 1)) {
    findings.push(`wrong number of plural forms in "${key}"`);
  }
  return findings;
}

/** The names of the values a text takes. */
export function placeholdersIn(text: string): ReadonlySet<string> {
  return new Set([...text.matchAll(/\{\s*([^}\s]+)\s*\}/g)].map(([, name = '']) => name));
}

function placeholders(text: string): string {
  return [...placeholdersIn(text)].sort(compareNames).join();
}
