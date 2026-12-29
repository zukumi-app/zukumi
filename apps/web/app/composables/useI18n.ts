import type { Messages } from '~/texts/messages';

/** The language the page shows, and its texts by any key. */
export function useI18n(): Pick<Messages, 'locale' | 't'> {
  return useNuxtApp().$i18n;
}
