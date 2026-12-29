import { ensureStartTexts } from '~/texts/start-texts';

let isLeaving = false;

/** Starts the page again if its first texts have not arrived. */
export default defineNuxtPlugin({
  name: 'start-texts',
  // Has to listen before any texts load.
  enforce: 'pre',
  setup: () => {
    globalThis.addEventListener('beforeunload', () => {
      isLeaving = true;
    });
  },
  hooks: {
    'app:created': async () => {
      const { $i18n } = useNuxtApp();
      await ensureStartTexts({
        hasTexts: () => $i18n.te('app.name', $i18n.locale.value),
        isLeaving: () => isLeaving,
        wasReloaded: () =>
          performance
            .getEntriesByType('navigation')
            .some(
              (entry) => entry instanceof PerformanceNavigationTiming && entry.type === 'reload',
            ),
        storage: sessionStorage,
        reload: () => {
          globalThis.location.reload();
        },
      });
    },
  },
});
