import type { Language } from '@zukumi/model';
import { sourceLanguage } from '~~/i18n/languages';
import { pluralRules } from '~~/i18n/plural-forms';
import { languageCookie, languageIn } from '~/texts/language-cookie';
import type { Table } from '~/texts/loaded-areas';
import { Messages } from '~/texts/messages';

const tables = import.meta.glob<Table>('../../.data/locales/*/{common,overview}.json', {
  import: 'default',
  // The build writes them into a hidden directory.
  exhaustive: true,
});
const start = Map.groupBy(Object.entries(tables), ([path]) => path.split('/').at(-2) ?? '');

/** Tests also select the artificial language, which nobody can choose. */
const isThere = (code: string | null): code is Language => code !== null && start.has(code);

/** Shows the page in the language of the device. The browser is not asked for one. */
export default defineNuxtPlugin({
  // Whatever starts with the page may need a text.
  enforce: 'pre',
  dependsOn: ['start-texts'],
  setup: async () => {
    const kept = languageIn(document.cookie);
    const first = isThere(kept) ? kept : sourceLanguage;
    const messages = new Messages(
      {
        start: new Map([...start].map(([code, files]) => [code, files.map(([, load]) => load)])),
        rules: pluralRules,
        keep: (language) => {
          // Without a cookie it is the source anyway. Writing it down would look like a choice.
          if (language === sourceLanguage && languageIn(document.cookie) === null) return;
          document.cookie = languageCookie(language);
        },
        missing: (key, language) => {
          reportError(new Error(`There is no text for ${key} in ${language}`));
        },
      },
      first,
    );
    // Without the first texts, the page starts again before it shows anything.
    await messages.setLocale(first).catch(() => undefined);
    return { provide: { i18n: messages } };
  },
});
