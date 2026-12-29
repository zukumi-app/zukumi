import { languages, upcomingLanguages } from '@zukumi/model';
import { broaderCodes } from './language-codes.ts';
import { pluralForms } from './plural-forms.ts';
import type { TextsByKey } from './text-tree.ts';

export interface OwnTexts {
  readonly code: string;
  readonly texts: TextsByKey;
}

/** Also those that nobody can choose yet. */
export const knownCodes: readonly string[] = [...languages, ...upcomingLanguages];
const [sourceCode] = languages;

/** Whether it only holds what differs from a broader language. */
export function isVariant(code: string): boolean {
  return broaderCodes(code).some((broader) => knownCodes.includes(broader));
}

/** The languages a language takes missing texts from, the nearest first and the source last. */
export function heritageOf(code: string): readonly string[] {
  const broader = broaderCodes(code).filter((other) => knownCodes.includes(other));
  return code === sourceCode ? [] : [...new Set([...broader, sourceCode])];
}

/** The texts a language has, by itself and from the languages it inherits from. */
export function wholeTexts(code: string, own: (code: string) => TextsByKey): TextsByKey {
  return inheritedTexts([code, ...heritageOf(code)].map((one) => ({ code: one, texts: own(one) })));
}

/** Every text in the wording of the first language that has it, the most special one first. */
export function inheritedTexts(line: readonly OwnTexts[]): TextsByKey {
  const own = line[0]?.code ?? '';
  const all = new Map<string, string>();
  for (const { code, texts } of line.toReversed()) {
    for (const [key, text] of texts) all.set(key, withFormsOf(own, text, code));
  }
  return all;
}

/** Another language can count differently, so its forms take the places they have here. */
function withFormsOf(code: string, text: string, from: string): string {
  const forms = text.split(' | ');
  if (code === from || forms.length === 1) return text;
  const theirs = pluralForms(from);
  const last = forms.at(-1) ?? '';
  return pluralForms(code)
    .map((form) => forms[theirs.indexOf(form)] ?? last)
    .join(' | ');
}
