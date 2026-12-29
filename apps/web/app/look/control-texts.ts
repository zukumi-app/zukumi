import { computed, provide, type ComputedRef, type InjectionKey } from 'vue';
import { directionFor } from '~~/i18n/languages';

/** What the library asks its table for, as far as the app uses the controls. */
export interface ControlTexts {
  readonly name: string;
  readonly code: string;
  readonly dir: 'ltr' | 'rtl';
  readonly messages: {
    readonly modal: { readonly close: string };
    readonly slideover: { readonly close: string };
    readonly selectMenu: { readonly noData: string; readonly noMatch: string };
  };
}

/** The library offers this name for others. */
export const controlTextsKey: InjectionKey<ComputedRef<ControlTexts>> =
  Symbol.for('nuxt-ui.locale-context');

/** The few words that controls of the library say by themselves, in the language of the person. */
export function useControlTexts(): ComputedRef<ControlTexts> {
  const text = useText();
  const { locale } = useI18n();
  return computed(() => {
    const close = text('common.close');
    const nothing = text('common.nothing');
    return {
      name: locale.value,
      code: locale.value,
      dir: directionFor(locale.value),
      messages: {
        modal: { close },
        slideover: { close },
        selectMenu: { noData: nothing, noMatch: nothing },
      },
    };
  });
}

/**
 * Tells the controls of the library the language of the person. Its own component for that also
 * brings messages, tooltips and dialogs along, which the app does not use.
 */
export function provideControlTexts(): void {
  provide(controlTextsKey, useControlTexts());
}
