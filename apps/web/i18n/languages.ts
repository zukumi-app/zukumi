import { languages as codes, type Language } from '@zukumi/model';

export const [sourceLanguage] = codes;

export interface OfferedLanguage<Code extends string = Language> {
  readonly code: Code;
  /** In the language itself, so that everyone finds their own. */
  readonly name: string;
  /** Region whose dates and numbers are used. */
  readonly formats: string;
}

/** Only for languages whose plain code stands for the formats of another region. */
const regions: Readonly<Record<string, string>> = { en: 'en-GB' };

export function describeLanguage<Code extends string>(code: Code): OfferedLanguage<Code> {
  const name = new Intl.DisplayNames(code, { type: 'language' }).of(code) ?? code;
  return {
    code,
    name: name.charAt(0).toLocaleUpperCase(code) + name.slice(1),
    formats: formatsFor(code),
  };
}

export function formatsFor(code: string): string {
  return regions[code] ?? code;
}

/** Everything the app offers follows from the list of codes and the tables next to it. */
export const languages: readonly OfferedLanguage[] = codes.map((code) => describeLanguage(code));
