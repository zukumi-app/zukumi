import type { PageCore } from './core';

/** Begins once everything is there. */
export function usePageStart(core: PageCore): void {
  const { later } = core;
  // The board is of use from then on.
  watch(core.opened.session, later.loadAhead, { once: true });
  void core.loading.load().then(() => {
    core.receiving.onceReadable(() => {
      if (core.opened.board.value?.right === 'full')
        void core.receiving.warnAboutQuota(core.base.id);
    });
  });
  useHead({
    title: () =>
      (core.opened.board.value ?? core.opened.closed.value)?.name ?? core.base.text('app.name'),
  });
}
