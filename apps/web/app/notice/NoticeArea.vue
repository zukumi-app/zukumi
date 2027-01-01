<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import StripButton from '~/look/StripButton.vue';
import {
  dismissNotice,
  dismissPassingNotices,
  holdNotices,
  notices,
  resumeNotices,
  type ShownNotice,
} from './notices';
import type { Size } from '~/selection/bar-place';
import { placeNotices } from './place-notices';
import { noticeRoom } from './use-notice-room';

const text = useText();
const area = useTemplateRef<HTMLElement>('area');
const size = shallowRef<Size>({ width: 0, height: 0 });

const observer = new ResizeObserver(([entry]) => {
  const box = entry?.borderBoxSize[0];
  if (box !== undefined) size.value = { width: box.inlineSize, height: box.blockSize };
});
/** In a tab nobody looks at, a notice would be gone before it was seen. */
function onVisibilityChange(): void {
  if (document.hidden) holdNotices();
  else resumeNotices();
}
const keysThatMoveFocus = /^(Tab|F6|Home|End|Arrow\w+)$/;
let isMovedByKey = false;
function onKeydown({ key }: KeyboardEvent): void {
  if (!keysThatMoveFocus.test(key)) return;
  isMovedByKey = true;
  // The focus moves before the next task.
  setTimeout(() => {
    isMovedByKey = false;
  });
}
/**
 * On a small canvas notices may cover a bar, but not the control somebody moves to with a key. If
 * the page itself moves the focus, as after a dialog, nobody has read the notice yet.
 */
function onFocus({ target }: FocusEvent): void {
  if (!isMovedByKey || noticeRoom.value === null || !(target instanceof HTMLElement)) return;
  if (!target.matches('a, button, input, textarea') || area.value?.contains(target) === true)
    return;
  // Only then has the page scrolled to the control.
  requestAnimationFrame(() => {
    if (area.value !== null && overlaps(area.value, target)) dismissPassingNotices();
  });
}
function overlaps(one: HTMLElement, other: HTMLElement): boolean {
  const [a, b] = [one.getBoundingClientRect(), other.getBoundingClientRect()];
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}
onMounted(() => {
  if (area.value !== null) observer.observe(area.value);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('keydown', onKeydown, { capture: true });
  document.addEventListener('focusin', onFocus);
});
onBeforeUnmount(() => {
  observer.disconnect();
  document.removeEventListener('visibilitychange', onVisibilityChange);
  document.removeEventListener('keydown', onKeydown, { capture: true });
  document.removeEventListener('focusin', onFocus);
});

const place = computed(() => {
  const room = noticeRoom.value;
  if (room === null) return undefined;
  const { x, y } = placeNotices(size.value, room.canvas, room.bars, room.selection);
  return { left: `${String(room.canvas.x + x)}px`, top: `${String(room.canvas.y + y)}px` };
});

function act({ id, action }: ShownNotice): void {
  dismissNotice(id);
  action?.run();
}
</script>

<template>
  <div
    ref="area"
    class="pointer-events-none fixed z-50 flex w-max max-w-[min(36rem,calc(100vw-24px))] flex-col items-center gap-2"
    :class="{ 'bottom-6 left-1/2 -translate-x-1/2': place === undefined }"
    :style="place"
    role="status"
    aria-atomic="false"
    :data-area="notices.length > 0 ? 'notice' : undefined"
  >
    <div
      v-for="notice in notices"
      :key="notice.id"
      class="notice pointer-events-auto flex min-h-(--zk-component-notice-bar-height) max-w-full items-center gap-3 rounded-lg bg-notice ps-4 pe-2 text-on-notice"
      @pointerenter="holdNotices"
      @pointerleave="resumeNotices"
      @focusin="holdNotices"
      @focusout="resumeNotices"
    >
      <p class="py-2">{{ notice.text }}</p>
      <StripButton v-if="notice.action" @click="act(notice)">
        {{ notice.action.label }}
      </StripButton>
      <button
        type="button"
        class="grid size-9 shrink-0 place-items-center rounded-sm pointer-coarse:size-11"
        :aria-label="text('common.close')"
        @click="dismissNotice(notice.id)"
      >
        <AppIcon name="close" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.notice :focus-visible {
  outline-color: var(--zk-color-notice-focus);
}
</style>
