/** Loads the texts of the page that the first picture does without. Resolves once they are there. */
export function useLaterTexts(): () => Promise<void> {
  const { $areas, $i18n } = useNuxtApp();
  const { currentRoute } = useRouter();
  return () => $areas.need(currentRoute.value.meta.laterAreas ?? [], $i18n.locale.value);
}
