import { languages as codes, type Language } from '@zukumi/model';
import { publicCode } from './language-codes.ts';

export const [sourceLanguage] = codes;

export interface OfferedLanguage<Code extends string = Language> {
  readonly code: Code;
  /** In the language itself, so that everyone finds their own. */
  readonly name: string;
  /** Region whose dates and numbers are used. */
  readonly formats: string;
}

/** Only for languages whose plain code stands for the formats of another region. */
const regions: Readonly<Record<string, string>> = { en: 'en-GB', pt: 'pt-BR' };

export function describeLanguage<Code extends string>(code: Code): OfferedLanguage<Code> {
  const name = nameOf(code);
  return {
    code,
    name: name.charAt(0).toLocaleUpperCase(code) + name.slice(1),
    formats: formatsFor(code),
  };
}

/** "Deutsch (Deutschland, BY)" for a region below a country, which has no name in the browser. */
function nameOf(code: string): string {
  const known = publicCode(code);
  const names = new Intl.DisplayNames(known, { type: 'language', languageDisplay: 'standard' });
  const name = names.of(known) ?? known;
  const region = code.slice(known.length).replace(/^-x-/, '').toUpperCase();
  return region === '' ? name : name.replace(/\)$/, `, ${region})`);
}

export function formatsFor(code: string): string {
  return regions[code] ?? code;
}

const rightToLeft: ReadonlySet<string> = new Set(['ar', 'fa', 'he', 'ur']);

/** Side from which the pages of a language run. */
export function directionFor(code: string): 'ltr' | 'rtl' {
  return rightToLeft.has(code.replace(/-.*/, '')) ? 'rtl' : 'ltr';
}

/** Everything the app offers follows from the list of codes and the tables next to it. */
export const languages: readonly OfferedLanguage[] = codes.map((code) => describeLanguage(code));
