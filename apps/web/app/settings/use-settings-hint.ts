import { watch } from 'vue';
import { usePreferences } from '../composables/usePreferences';
import { useText } from '../composables/useText';
import { dismissNotice, showNotice } from '../notice/notices';
import { currentMe } from '../session/session';
import { openMySpace } from './my-space';

/**
 * Tells everybody once, on the first page, that texts and buttons can become larger. It looks the same
 * for all, and nobody stores who follows it.
 */
export function useSettingsHint(): void {
  const text = useText();
  const preferences = usePreferences();
  const { currentRoute } = useRouter();

  watch(
    () => (currentRoute.value.path === '/' ? currentMe.value?.person.id : undefined),
    (person, _before, onCleanup) => {
      if (person === undefined || currentMe.value?.preferences.settingsHintShown !== false) return;
      const id = showNotice({
        text: text('settingsHint.text'),
        action: {
          label: text('settingsHint.open'),
          run: () => {
            // The language can have changed since the hint appeared.
            openMySpace(text('settingsHint.open'));
          },
        },
        stays: true,
      });
      onCleanup(() => {
        dismissNotice(id);
      });
      // If that cannot be saved, the hint comes once more the next time.
      preferences.change({ settingsHintShown: true }).catch(() => undefined);
    },
    { immediate: true },
  );
}
