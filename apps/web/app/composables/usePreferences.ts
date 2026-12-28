import type { Language } from '@zukumi/model';
import type { PreferencesPatch } from '@zukumi/model/service';
import { showNotice } from '../notice/notices';
import {
  changePreferences,
  startSession,
  suggestLanguage,
  type PreferenceTargets,
} from '../session/session';

/** Connects the session with the language and the colour scheme of the page. */
export function usePreferences(): {
  start: () => Promise<void>;
  change: (change: PreferencesPatch) => Promise<void>;
  suggest: (language: Language) => Promise<void>;
} {
  const { $areas, $i18n } = useNuxtApp();
  const colorMode = useColorMode();
  const problemText = useProblemText();
  const targets: PreferenceTargets = {
    setLanguage: async (language) => {
      const locale = $i18n.localeCodes.value.find((code) => code === language);
      if (locale === undefined) throw new Error(`There are no texts in ${language}`);
      await Promise.all([$areas.prepare(language), $i18n.loadLocaleMessages(locale)]);
      // A table that is missing is no failure for the module, but people would see keys.
      if (!$i18n.te('app.name', locale))
        throw new Error(`The first texts of ${locale} are missing`);
      await $i18n.setLocale(locale);
    },
    setColorScheme: (scheme) => {
      colorMode.preference = scheme;
    },
    notKept: (error) => {
      showNotice({ text: problemText(error) });
    },
  };
  return {
    start: () => startSession(targets),
    change: (change) => changePreferences(change, targets),
    suggest: (language) => suggestLanguage(language, targets),
  };
}
