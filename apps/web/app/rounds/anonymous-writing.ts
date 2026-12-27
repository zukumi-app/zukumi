import { readonly, shallowRef } from 'vue';

const isActive = shallowRef(false);

/** Whether the person has notes that a new sign-in would take out of reach until the reveal. */
export const hasAnonymousNotes = readonly(isActive);

export function setAnonymousNotes(isWriting: boolean): void {
  isActive.value = isWriting;
}
