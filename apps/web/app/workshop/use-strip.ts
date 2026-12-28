import type { WorkshopState } from '@zukumi/model/service';
import { computed, onScopeDispose, shallowRef, watch, type ComputedRef, type Ref } from 'vue';
import {
  currentTime,
  momentBetween,
  untilNextSecond,
  type CurrentTime,
  type Moment,
} from './current-time';
import type { ServerClock } from './server-clock';
import { stripOf, untilCountdown, type StripContent } from './strip';

/** Keeps the strip up to date, second by second only while time is running. */
export function useStrip(
  state: Readonly<Ref<WorkshopState | null>>,
  clock: ServerClock,
  happened: (moment: Moment) => void,
): ComputedRef<StripContent | null> {
  const now = shallowRef(0);
  const content = computed(() => (state.value === null ? null : stripOf(state.value, now.value)));
  /** Unknown at first: whoever opens the board later hears nothing about the past. */
  let before: CurrentTime | null | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function look(): void {
    clearTimeout(timer);
    if (state.value === null) return;
    now.value = clock.at(Date.now());
    const time = content.value?.time ?? null;
    const moment = before === undefined ? null : momentBetween(before, time);
    before = time;
    if (moment !== null) happened(moment);
    const running = currentTime(state.value, now.value);
    const wait =
      time === null && running !== null ? untilCountdown(running) : untilNextSecond(time);
    const next = [wait, untilShown(state.value, now.value)].filter((each) => each !== null);
    if (next.length > 0) timer = setTimeout(look, Math.min(...next));
  }

  watch(state, look, { immediate: true, flush: 'sync' });
  onScopeDispose(() => {
    clearTimeout(timer);
  });
  return content;
}

/** Milliseconds until the notes of the round are shown, which ends it before the server says so. */
function untilShown({ round }: WorkshopState, now: number): number | null {
  if (round === null || round.shownAt === null) return null;
  const rest = Date.parse(round.shownAt) - now;
  return rest > 0 ? rest : null;
}
