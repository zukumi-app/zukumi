<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import { useFirstItem } from './first-item';

/** The menu of a button elsewhere on the page. Loads apart from it, because it brings a lot along. */
const { at, items, side, align } = defineProps<{
  at: HTMLElement;
  items: DropdownMenuItem[][];
  side: 'top' | 'bottom' | 'left' | 'right';
  align: 'start' | 'center' | 'end';
}>();
const emit = defineEmits<{ close: [] }>();
const slots = defineSlots<Record<string, () => unknown>>();

useFirstItem();

/** The menu itself has no button to return to. */
function returnFocus(event: Event): void {
  event.preventDefault();
  at.focus();
}

/** A click on the button closes the menu already. Closing it here as well would open it again. */
function stayForButton(event: Event): void {
  if (event.target instanceof Node && at.contains(event.target)) event.preventDefault();
}

const content = computed(() => ({
  reference: at,
  side,
  align,
  'aria-label': at.getAttribute('aria-label') ?? undefined,
  onCloseAutoFocus: returnFocus,
  onInteractOutside: stayForButton,
}));
</script>

<template>
  <UDropdownMenu
    :open="true"
    :modal="false"
    :items="items"
    :content="content"
    @update:open="emit('close')"
  >
    <span class="hidden" aria-hidden="true" />
    <template v-for="(_, name) in slots" #[name]><slot :name="name" /></template>
  </UDropdownMenu>
</template>
