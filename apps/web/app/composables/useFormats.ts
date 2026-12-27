import { formatsFor } from '~~/i18n/languages';

/** Region of the person for dates, numbers and lists. */
export function useFormats(): ComputedRef<string> {
  const { locale } = useI18n();
  return computed(() => formatsFor(locale.value));
}
