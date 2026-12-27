import type { Locale, Messages } from '@nuxt/ui';
import { computed, provide, type ComputedRef } from 'vue';

/** The few words that controls of the library say by themselves, in the language of the person. */
export function useControlTexts(): ComputedRef<Locale<Messages>> {
  const text = useText();
  const { locale } = useI18n();
  return computed(() => {
    const close = text('common.close');
    const nothing = text('common.nothing');
    return {
      name: locale.value,
      code: locale.value,
      dir: 'ltr',
      messages: {
        modal: { close },
        slideover: { close },
        selectMenu: { noData: nothing, noMatch: nothing },
      },
    } as Partial<Locale<Messages>> as Locale<Messages>;
  });
}

/**
 * Tells the controls of the library the language of the person. Its own component for that also
 * brings messages, tooltips and dialogs along, which the app does not use.
 */
export function provideControlTexts(): void {
  // The library offers this name for others.
  provide(Symbol.for('nuxt-ui.locale-context'), useControlTexts());
}
