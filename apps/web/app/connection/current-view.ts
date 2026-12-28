import type { DocumentView } from '@zukumi/model';

/** Always the view that counts right now, under one name. */
export function currentView(shown: () => DocumentView): DocumentView {
  return {
    get size() {
      return shown().size;
    },
    get: (id) => shown().get(id),
    ids: () => shown().ids(),
  };
}
