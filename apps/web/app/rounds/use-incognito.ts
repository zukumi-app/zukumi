import { without } from '@zukumi/model';
import type { Incognito, WorkshopState } from '@zukumi/model/service';
import { onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import type { ServerClock } from '../workshop/server-clock';

/**
 * Whether nobody may learn who works where, from the start of a round until shortly after its reveal.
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
    const now = clock.at(Date.now());
    const incognito = modeAt(state.value, now);
    const [begins, ends] = [timeOf(incognito?.startsAt), timeOf(incognito?.endsAt)];
    const nextBegins = timeOf(state.value?.round?.startsAt);
    const isOn = now >= begins && now < ends;
    // The same mode stays the same object, because the canvas compares.
    if (!isOn) shown.value = null;
    else if (JSON.stringify(shown.value) !== JSON.stringify(incognito)) shown.value = incognito;
    const next = Math.min(...[begins, nextBegins, ends].filter((time) => time > now));
    if (next !== Infinity) timer = setTimeout(look, next - now);
  }

  watch(state, look, { immediate: true, flush: 'sync' });
  onScopeDispose(() => {
    clearTimeout(timer);
  });
  return shown;
}

/** Nobody tells when a round begins that was announced, so its rule about names begins here. */
function modeAt(state: WorkshopState | null, now: number): Incognito | null {
  if (state === null || state.incognito === null) return null;
  const { incognito, round } = state;
  if (round === null || now < timeOf(round.startsAt)) return incognito;
  const mode = without(incognito, 'unnamedBy');
  return round.names === 'shown' ? mode : { ...mode, unnamedBy: round.id };
}

/** Without a time it never comes. */
function timeOf(time: string | null | undefined): number {
  return typeof time === 'string' ? Date.parse(time) : Infinity;
}
