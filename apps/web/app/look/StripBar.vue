<script setup lang="ts">
/**
 * A dark bar above the board, only as wide as what it says. Its parts stand in one line. Without
 * enough room each gets a line of its own, and the bar becomes as wide as the widest.
 */
defineProps<{ label?: string }>();
defineSlots<{ default?: () => unknown }>();
const bar = useTemplateRef<HTMLElement>('bar');

/** Before the next picture, so that nobody sees the line break. */
function arrange(): void {
  const element = bar.value;
  if (element === null) return;
  element.classList.remove('stacked');
  const shown = [...element.children].filter((part) => part.getBoundingClientRect().width > 0);
  const [first, last] = [shown.at(0), shown.at(-1)].map((part) => part?.getBoundingClientRect());
  const isBroken = first !== undefined && last !== undefined && last.top >= first.bottom;
  element.classList.toggle('stacked', isBroken);
}

const observer = new ResizeObserver(arrange);
function observe(): void {
  observer.disconnect();
  const element = bar.value;
  if (element === null) return;
  const room = element.closest('[data-strip-room]');
  for (const part of [...element.children, ...(room === null ? [] : [room])])
    observer.observe(part);
}
onMounted(observe);
onUpdated(observe);
onBeforeUnmount(() => {
  observer.disconnect();
});
</script>

<template>
  <section
    ref="bar"
    :aria-label="label"
    class="strip-bar flex min-h-(--zk-component-notice-bar-height) w-fit max-w-full flex-wrap items-center justify-center gap-x-4 rounded-lg bg-notice px-4 py-1 text-center text-on-notice"
  >
    <slot />
  </section>
</template>

<style scoped>
.strip-bar.stacked {
  flex-flow: column nowrap;
}

.strip-bar :focus-visible {
  outline-color: var(--zk-color-notice-focus);
}
</style>
