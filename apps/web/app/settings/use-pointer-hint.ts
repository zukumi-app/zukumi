import type { Id } from '@zukumi/model';
import { watch } from 'vue';
import { usePreferences } from '../composables/usePreferences';
import { useText } from '../composables/useText';
import { dismissNotice, showNotice } from '../notice/notices';
import { currentMe } from '../session/session';

function whoHides(): Id | null {
  const me = currentMe.value;
  return me === null || me.preferences.showOwnPointer ? null : me.person.id;
}

/**
 * Tells whoever hides their pointer once that others see it now, because the organization has decided
 * so. After it has allowed hiding again, the next such decision is news again.
 */
export function usePointerHint(): void {
  const text = useText();
  const preferences = usePreferences();
  // If that cannot be saved, the hint comes once more the next time.
  const keep = (pointerHintShown: boolean): void => {
    preferences.change({ pointerHintShown }).catch(() => undefined);
  };

  watch(
    [whoHides, () => currentMe.value?.mayHidePointer ?? true] as const,
    ([person, mayHide], _before, onCleanup) => {
      if (person === null) return;
      const isTold = currentMe.value?.preferences.pointerHintShown === true;
      if (mayHide && isTold) keep(false);
      if (mayHide || isTold) return;
      const id = showNotice({ text: text('pointerHint.text'), stays: true, outlivesBoard: true });
      onCleanup(() => {
        dismissNotice(id);
      });
      keep(true);
    },
    { immediate: true },
  );
}
