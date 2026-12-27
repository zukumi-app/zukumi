<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import { dismissNotice, holdNotices, notices, resumeNotices, type ShownNotice } from './notices';
import { placeNotices, type Size } from './place-notices';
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
onMounted(() => {
  if (area.value !== null) observer.observe(area.value);
  document.addEventListener('visibilitychange', onVisibilityChange);
});
onBeforeUnmount(() => {
  observer.disconnect();
  document.removeEventListener('visibilitychange', onVisibilityChange);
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
      class="notice pointer-events-auto flex min-h-(--sr-component-notice-bar-height) max-w-full items-center gap-3 rounded-lg bg-notice ps-4 pe-2 text-on-notice"
      @pointerenter="holdNotices"
      @pointerleave="resumeNotices"
      @focusin="holdNotices"
      @focusout="resumeNotices"
    >
      <p class="py-2">{{ notice.text }}</p>
      <button
        v-if="notice.action"
        type="button"
        class="min-h-9 rounded-sm px-3 text-label underline underline-offset-4 pointer-coarse:min-h-11"
        @click="act(notice)"
      >
        {{ notice.action.label }}
      </button>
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
  outline-color: var(--sr-color-notice-focus);
}
</style>
