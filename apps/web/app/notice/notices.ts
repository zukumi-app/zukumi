import type { Id } from '@zukumi/model';
import { computed, shallowRef } from 'vue';

export interface Notice {
  readonly text: string;
  readonly action?: { readonly label: string; readonly run: () => void };
  /** For what nobody finds anywhere else once it is gone. Usual ones go by themselves. */
  readonly stays?: boolean;
  /** Concerns the person and not the board, so it is still true after leaving the board. */
  readonly outlivesBoard?: boolean;
  /** Of several with the same topic, only the newest is of use. */
  readonly topic?: Topic;
  /** What it concerns, where the same words can be about something else. */
  readonly about?: Id;
}

export type Topic = 'address' | 'export' | 'session';

export interface ShownNotice extends Notice {
  readonly id: number;
}

const usualTime = 6000;
const timeToUndo = 10_000;
const mostAtOnce = 3;

const shown = shallowRef<readonly ShownNotice[]>([]);
const timers = new Map<number, ReturnType<typeof setTimeout>>();
let lastId = 0;
let isHeld = false;

/** The newest comes last. One that stays and has no room comes back as soon as another one goes. */
export const notices = computed(() => shown.value.slice(-mostAtOnce));

/** Returns the number to dismiss it by. */
export function showNotice(notice: Notice): number {
  const added = { ...notice, id: ++lastId };
  const others = shown.value.filter((earlier) => !replaces(notice, earlier));
  const surplus = others.length + 1 - mostAtOnce;
  const [oldest] = surplus > 0 ? others.filter(({ stays }) => stays !== true) : [];
  keepOnly([...others.filter((earlier) => earlier !== oldest), added]);
  if (!isHeld) start(added);
  return added.id;
}

/**
 * The same again says nothing new. Undo takes back the last step, so only the newest offer is true.
 * One that stays has an offer of its own, which nothing else replaces.
 */
function replaces(notice: Notice, earlier: Notice): boolean {
  const isAboutTheSame = notice.topic !== undefined && notice.topic === earlier.topic;
  const offersTheSame =
    earlier.stays !== true &&
    notice.action !== undefined &&
    notice.action.label === earlier.action?.label;
  const saysTheSame = notice.text === earlier.text && notice.about === earlier.about;
  return isAboutTheSame || offersTheSame || saysTheSame;
}

/** Keeps a notice true while it stands. One that is gone stays gone. */
export function changeNotice(id: number, text: string): void {
  shown.value = shown.value.map((notice) => (notice.id === id ? { ...notice, text } : notice));
}

export function dismissNotice(id: number): void {
  keepOnly(shown.value.filter((notice) => notice.id !== id));
}

/** Leaves what nobody finds anywhere else. */
export function dismissPassingNotices(): void {
  keepOnly(shown.value.filter(({ stays }) => stays === true));
}

export function dismissTopic(topic: Topic): void {
  keepOnly(shown.value.filter((notice) => notice.topic !== topic));
}

/** Has to be called when a board closes. */
export function dismissNotices(): void {
  keepOnly(shown.value.filter(({ outlivesBoard }) => outlivesBoard === true));
}

/** Has to be called when the person goes. Whoever comes next must neither read nor press any of them. */
export function dismissAllNotices(): void {
  keepOnly([]);
}

/** Keeps all notices while the pointer or the focus is on one, so that none moves away below it. */
export function holdNotices(): void {
  isHeld = true;
  for (const { id } of shown.value) clearTimeout(timers.get(id));
}

export function resumeNotices(): void {
  isHeld = false;
  for (const notice of shown.value) start(notice);
}

function start({ id, action, stays }: ShownNotice): void {
  clearTimeout(timers.get(id));
  if (stays === true) return;
  const time = action === undefined ? usualTime : timeToUndo;
  timers.set(
    id,
    setTimeout(() => {
      dismissNotice(id);
    }, time),
  );
}

function keepOnly(kept: readonly ShownNotice[]): void {
  for (const [id, timer] of timers) {
    if (kept.some((notice) => notice.id === id)) continue;
    clearTimeout(timer);
    timers.delete(id);
  }
  // A notice that goes takes the pointer and the focus with it.
  if (kept.length === 0) isHeld = false;
  shown.value = kept;
}
