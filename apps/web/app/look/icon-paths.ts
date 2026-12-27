import { shallowRef } from 'vue';
import type { icons, IconName } from './icons';
import { startIcons } from './start-icons';

const all = shallowRef<typeof icons | null>(null);
let loading: Promise<void> | null = null;

export function loadIcons(): Promise<void> {
  loading ??= import('./icons').then(
    ({ icons }) => {
      all.value = icons;
    },
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

/** The lines of an icon. Empty for the moment until those for later have loaded. */
export function pathOf(name: IconName): string {
  const known: Partial<Record<IconName, string>> = all.value ?? startIcons;
  const path = known[name];
  // Without its icon a button still has its name. The next one that is missing tries again.
  if (path === undefined) void loadIcons().catch(() => undefined);
  return path ?? '';
}
