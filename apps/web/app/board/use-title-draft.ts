import { computed, shallowRef, watch, type ComputedRef, type ShallowRef } from 'vue';

export interface TitleDraft {
  /** What stands in the field. */
  readonly draft: ShallowRef<string>;
  /** Whether a name has been entered that nobody has asked to save yet. An empty one never is. */
  readonly isUnsaved: ComputedRef<boolean>;
  save: () => void;
  discard: () => void;
}

export function useTitleDraft(name: () => string, rename: (name: string) => void): TitleDraft {
  const draft = shallowRef(name());
  /** Follows at once, while the page takes a moment to pass on the new name. */
  const known = shallowRef(name());
  const wanted = computed(() => draft.value.trim());
  const isUnsaved = computed(() => wanted.value !== '' && wanted.value !== known.value);

  watch(name, (changed) => {
    // Somebody else has renamed it. What the person is writing stays.
    const isEdited = draft.value !== known.value;
    known.value = changed;
    if (!isEdited) draft.value = changed;
  });

  function discard(): void {
    draft.value = known.value;
  }

  return {
    draft,
    isUnsaved,
    discard,
    save: () => {
      if (isUnsaved.value) {
        known.value = wanted.value;
        rename(wanted.value);
      }
      discard();
    },
  };
}
