import type { PreferencesPatch } from '@zukumi/model/service';
import { computed, type ComputedRef } from 'vue';
import { announce } from '../announce/announcer';
import { usePreferences } from '../composables/usePreferences';
import { useProblemText } from '../composables/useProblemText';
import { useText, type TextKey } from '../composables/useText';
import { showNotice } from '../notice/notices';

export interface Switch {
  readonly isOn: ComputedRef<boolean>;
  readonly toggle: () => void;
}

/** A setting that can also be switched with one click where people notice it. */
export function useSwitch({
  isOn: read,
  change,
  said,
}: {
  readonly isOn: () => boolean;
  readonly change: (isOn: boolean) => PreferencesPatch;
  /** What a screen reader says afterwards. */
  readonly said: { readonly on: TextKey; readonly off: TextKey };
}): Switch {
  const text = useText();
  const problemText = useProblemText();
  const preferences = usePreferences();
  const isOn = computed(read);

  function toggle(): void {
    const next = !isOn.value;
    announce(text(next ? said.on : said.off));
    preferences.change(change(next)).catch((error: unknown) => {
      showNotice({ text: problemText(error) });
    });
  }

  return { isOn, toggle };
}
