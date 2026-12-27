import type { Phase, WorkshopState } from '@zukumi/model';
import { onScopeDispose, readonly, shallowRef, watch, type Ref } from 'vue';
import type { ServerClock } from '../workshop/server-clock';
import { roundMoment, untilNextMoment, type RoundMoment } from './round-moment';

/** Follows the round of the board and tells every change of its phase. */
export function useRound(
  state: Readonly<Ref<WorkshopState | null>>,
  clock: ServerClock,
  changed: (phase: Phase | null, before: Phase | null) => void,
): Readonly<Ref<RoundMoment | null>> {
  const moment = shallowRef<RoundMoment | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function look(): void {
    clearTimeout(timer);
    const now = clock.at(Date.now());
    const before = moment.value;
    moment.value = roundMoment(state.value?.round ?? null, now);
    const wait = moment.value && untilNextMoment(moment.value, now);
    if (wait !== null) timer = setTimeout(look, wait);
    const phase = moment.value?.phase ?? null;
    if (phase !== (before?.phase ?? null)) changed(phase, before?.phase ?? null);
  }

  watch(state, look, { immediate: true, flush: 'sync' });
  onScopeDispose(() => {
    clearTimeout(timer);
  });
  return readonly(moment) as Readonly<Ref<RoundMoment | null>>;
}
