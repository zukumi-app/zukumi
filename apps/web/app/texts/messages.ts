import type { Language } from '@zukumi/model';
import { readonly, shallowReactive, shallowRef, type Ref } from 'vue';
import type { PluralRule, PluralRules } from '../../i18n/plural-forms';
import { sourceLanguage } from '../../i18n/languages';
import { textsByKey } from '../../i18n/text-tree';
import type { Table } from './loaded-areas';

export type TextValues = Readonly<Record<string, string | number>>;

export interface MessagePorts {
  /** The first tables of each language there is, also of one that nobody can choose. */
  readonly start: ReadonlyMap<string, readonly (() => Promise<Table>)[]>;
  /** How each language counts. One without a rule counts like the source. */
  readonly rules: PluralRules;
  /** Remembers the language on this device. */
  readonly keep: (language: Language) => void;
  /** Hears about every text that is asked for and not there. */
  readonly missing: (key: string, language: string) => void;
}

/** Puts values into a text. With several forms, the rule finds the one for the count. */
export function fillText(text: string, values: TextValues, rule: PluralRule): string {
  const forms = text.split('|');
  const form = forms.length === 1 ? text : (forms[rule(Number(values['count']))] ?? '');
  return form
    .trim()
    .replaceAll(/\{\s*(\w+)\s*\}/g, (_place, name: string) => String(values[name] ?? ''));
}

/** All texts the page has so far, and the language it shows. */
export class Messages {
  readonly #ports: MessagePorts;
  readonly #tables = shallowReactive(new Map<string, Map<string, string>>());
  readonly #started = new Map<string, Promise<void>>();
  #wanted: Language | null = null;
  readonly #locale: Ref<Language>;
  readonly locale: Readonly<Ref<Language>>;

  constructor(ports: MessagePorts, first: Language) {
    this.#ports = ports;
    this.#locale = shallowRef(first);
    this.locale = readonly(this.#locale);
  }

  /** The text for a key. If there is none, it reports that and shows the key. */
  readonly t = (
    key: string,
    values: TextValues = {},
    language: string = this.#locale.value,
  ): string => {
    const text = this.#tables.get(language)?.get(key);
    if (text === undefined) {
      this.#ports.missing(key, language);
      return key;
    }
    const { rules } = this.#ports;
    return fillText(text, values, rules[language] ?? rules[sourceLanguage]);
  };

  readonly te = (key: string, language: string): boolean =>
    this.#tables.get(language)?.has(key) === true;

  readonly add = (language: string, table: Table): void => {
    const texts = textsByKey(table);
    const known = this.#tables.get(language);
    // Whatever shows one of the others need not look again.
    if (known === undefined) this.#tables.set(language, shallowReactive(new Map(texts)));
    else for (const [key, text] of texts) known.set(key, text);
  };

  /** Brings the first texts of a language. A failed attempt may be repeated. */
  readonly loadStart = (language: string): Promise<void> => {
    const loading = this.#started.get(language) ?? this.#fetchStart(language);
    this.#started.set(language, loading);
    return loading.catch((error: unknown) => {
      this.#started.delete(language);
      throw error;
    });
  };

  /** Shows a language once its texts are there, unless another one has been chosen by then. */
  readonly setLocale = async (
    language: Language,
    loadOthers?: () => Promise<void>,
  ): Promise<void> => {
    if (await this.#show(language, loadOthers)) this.#ports.keep(language);
  };

  /** Shows a language that nobody has chosen. The next page does not know of it. */
  readonly suggestLocale = async (
    language: Language,
    loadOthers?: () => Promise<void>,
  ): Promise<void> => {
    await this.#show(language, loadOthers);
  };

  /** Answers whether the language is still wanted once its texts are there. */
  async #show(
    language: Language,
    loadOthers: () => Promise<void> = () => Promise.resolve(),
  ): Promise<boolean> {
    this.#wanted = language;
    await Promise.all([loadOthers(), this.loadStart(language)]);
    // By now the page may need more than before.
    await loadOthers();
    if (language !== this.#wanted) return false;
    this.#locale.value = language;
    return true;
  }

  async #fetchStart(language: string): Promise<void> {
    const loads = this.#ports.start.get(language);
    if (loads === undefined) throw new Error(`There are no texts in ${language}`);
    const tables = await Promise.all(loads.map((load) => load()));
    for (const table of tables) this.add(language, table);
  }
}
