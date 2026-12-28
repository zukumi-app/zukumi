import type { SourceTables } from '~~/i18n/texts';

/** Goes through every table of the union on its own. */
type KeyOf<Messages> = Messages extends unknown
  ? {
      [Key in keyof Messages & string]: Messages[Key] extends string
        ? Key
        : `${Key}.${KeyOf<Messages[Key]>}`;
    }[keyof Messages & string]
  : never;

export type TextKey = KeyOf<SourceTables>;

/** For a key put together from values, which the compiler cannot see. Without a text the key itself shows. */
export function useComposedText(): (key: string) => string {
  const { t } = useNuxtApp().$i18n;
  return (key) => t(key);
}

/**
 * Looks up a text in the language of the person. Only keys of the source table are accepted. Also works
 * in parts without a component of their own that load later.
 */
export function useText(): (key: TextKey, values?: Record<string, string | number>) => string {
  const { t } = useNuxtApp().$i18n;
  return (key, values = {}) => t(key, values);
}
