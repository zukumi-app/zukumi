import type { Incognito, WorkshopState } from '@zukumi/model';
import { onScopeDispose, readonly, shallowRef, watch, type Ref } from 'vue';
import type { ServerClock } from '../workshop/server-clock';

/**
 * Whether nobody may learn who works where, from the start of a round until somebody turns it off.
 * `null` while everything can be seen.
 */
export function useIncognito(
  state: Readonly<Ref<WorkshopState | null>>,
  clock: Pick<ServerClock, 'at'>,
): Readonly<Ref<Incognito | null>> {
  const shown = shallowRef<Incognito | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function look(): void {
    clearTimeout(timer);
    const incognito = state.value?.incognito ?? null;
    const now = clock.at(Date.now());
    const [begins, ends] = [incognito?.startsAt, incognito?.endsAt].map((time) =>
      typeof time === 'string' ? Date.parse(time) : Infinity,
    ) as [number, number];
    const isOn = now >= begins && now < ends;
    // The same mode stays the same object, because the canvas compares.
    if (!isOn) shown.value = null;
    else if (JSON.stringify(shown.value) !== JSON.stringify(incognito)) shown.value = incognito;
    const next = [begins, ends].find((time) => time > now) ?? Infinity;
    if (next !== Infinity) timer = setTimeout(look, next - now);
  }

  watch(state, look, { immediate: true, flush: 'sync' });
  onScopeDispose(() => {
    clearTimeout(timer);
  });
  return readonly(shown) as Readonly<Ref<Incognito | null>>;
}
