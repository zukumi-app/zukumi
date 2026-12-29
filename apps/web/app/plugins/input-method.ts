import { keepComposingKeys } from '~/keyboard/input-method';

/** Listens before every part of a page. */
export default defineNuxtPlugin({
  name: 'input-method',
  enforce: 'pre',
  setup: () => {
    keepComposingKeys(globalThis);
  },
});
