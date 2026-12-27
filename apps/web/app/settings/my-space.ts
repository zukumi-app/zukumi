import { readonly, shallowRef } from 'vue';

const isOpen = shallowRef(false);
const search = shallowRef('');

/** Lies above every page, so that a board stays open below it. */
export const isMySpaceOpen = readonly(isOpen);
export const firstSearch = readonly(search);

/** With words to search for it opens at the setting they lead to. */
export function openMySpace(words = ''): void {
  search.value = words;
  isOpen.value = true;
}

export function closeMySpace(): void {
  isOpen.value = false;
}
