import type { Language } from '@zukumi/model';
import type { PreferencesPatch } from '@zukumi/model/service';
import { showNotice } from '../notice/notices';
import {
  changePreferences,
  startSession,
  suggestLanguage,
  type PreferenceTargets,
} from '../session/session';
import { languageCookie, languageIn } from '../texts/language-cookie';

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
    setLanguage: (language) => $i18n.setLocale(language, () => $areas.prepare(language)),
    setColorScheme: (scheme) => {
      colorMode.preference = scheme;
    },
    notKept: (error) => {
      showNotice({ text: problemText(error) });
    },
  };
  return {
    start: () => startSession(targets),
    change: async (change) => {
      await changePreferences(change, targets);
      // A choice is remembered as such, also one of the language the page starts in anyway.
      const { language = null } = change;
      if (language !== null && language === $i18n.locale.value) {
        document.cookie = languageCookie(language);
      }
    },
    suggest: async (language) => {
      // What this device remembers goes first.
      if (languageIn(document.cookie) !== null) return;
      await suggestLanguage(language, (suggested) =>
        $i18n.suggestLocale(suggested, () => $areas.prepare(suggested)),
      );
    },
  };
}
