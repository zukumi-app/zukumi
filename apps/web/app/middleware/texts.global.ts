import type { LaterArea } from '~~/i18n/areas';

declare module '#app' {
  interface PageMeta {
    /** Texts the page needs besides those of the start. */
    areas?: LaterArea[];
    /** Texts for what comes after the first picture. */
    laterAreas?: LaterArea[];
  }
}

/** Runs after the session, which may bring another language. */
export default defineNuxtRouteMiddleware(async (to) => {
  const { $areas, $i18n } = useNuxtApp();
  await $areas.need(to.meta.areas ?? [], $i18n.locale.value);
});
