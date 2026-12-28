<script setup lang="ts">
import BarButton from '~/look/BarButton.vue';
import { resumeWriting } from './resume-writing';

/** Button of the bar that opens a small panel with choices, on the side away from the objects. */
withDefaults(
  defineProps<{
    label: string;
    side: 'top' | 'bottom';
    description?: string | undefined;
  }>(),
  { description: undefined },
);
defineSlots<{ button: () => unknown; default: (props: { close: () => void }) => unknown }>();
const isOpen = shallowRef(false);
const resume = inject(resumeWriting, () => undefined);
/** With the keyboard the focus goes back to the button instead. */
let isByPointer = false;

function close(): void {
  isOpen.value = false;
  // At once, because the next character may come before the panel is gone.
  if (isByPointer) resume();
}

function onKeydown(event: KeyboardEvent): void {
  const { key, ctrlKey, metaKey, altKey } = event;
  const isCharacter = key.length === 1 && !ctrlKey && !metaKey && !altKey;
  // Whoever has chosen with the pointer goes on writing. The field takes the key that is on its way.
  if (isByPointer && isCharacter) resume();
  else isByPointer = false;
  // A tooltip on the focused choice would otherwise take the first Escape.
  if (key === 'Escape' && !event.defaultPrevented) {
    event.preventDefault();
    close();
  }
}

function onClosed(event: Event): void {
  if (!isByPointer) return;
  event.preventDefault();
  resume();
}
</script>

<template>
  <UPopover v-model:open="isOpen" :content="{ side, sideOffset: 12, onCloseAutoFocus: onClosed }">
    <BarButton :label="label" :aria-description="description"><slot name="button" /></BarButton>
    <template #content>
      <div
        class="flex w-max max-w-80 flex-col gap-3 p-3"
        @pointerdown="isByPointer = true"
        @keydown="onKeydown"
      >
        <slot :close="close" />
      </div>
    </template>
  </UPopover>
</template>
