import { showNotice } from '~/notice/notices';

/** The files of a page can be missing for a moment. A link that does nothing would leave people puzzled. */
export default defineNuxtPlugin(({ $i18n }) => {
  const missing = new WeakSet<Error>();
  globalThis.addEventListener('vite:preloadError', (event) => {
    if ('payload' in event && event.payload instanceof Error) missing.add(event.payload);
  });
  useRouter().onError((error: unknown, to) => {
    if (!(error instanceof Error) || !missing.has(error)) return;
    showNotice({
      text: $i18n.t('common.missing'),
      stays: true,
      action: {
        label: $i18n.t('common.retry'),
        // A new start of the page, because some browsers do not ask for a missing file again.
        run: () => {
          globalThis.location.assign(to.fullPath);
        },
      },
    });
  });
});
