<script setup lang="ts">
import { currentMe } from '~/session/session';
import PersonPanel from './PersonPanel.vue';
import { usePersonName } from './use-person-name';

/** The panel at the button that opened it. Loads with the first click, because it brings a lot along. */
const { at } = defineProps<{ at: HTMLElement }>();
const emit = defineEmits<{ close: []; settings: []; notifications: [] }>();

const personName = usePersonName();
let takesFocus = true;

/** The panel itself has no button to return to. */
function returnFocus(event: Event): void {
  event.preventDefault();
  if (takesFocus) at.focus();
}

/** A click on the button closes the panel already. Closing it here as well would open it again. */
function stayForButton(event: Event): void {
  if (event.target instanceof Node && at.contains(event.target)) event.preventDefault();
}

/** What opens next returns the focus to where it is now. */
function leave(): void {
  at.focus();
  takesFocus = false;
}

const content = computed(() => ({
  align: 'end' as const,
  // Usually the button inside a popover gives it its name.
  'aria-label': currentMe.value === null ? undefined : personName(currentMe.value.person),
  onCloseAutoFocus: returnFocus,
  onInteractOutside: stayForButton,
}));

function openSettings(): void {
  leave();
  emit('settings');
}

function openNotifications(): void {
  leave();
  emit('notifications');
}
</script>

<template>
  <UPopover :open="true" :reference="at" :content="content" @update:open="emit('close')">
    <template #content
      ><PersonPanel @settings="openSettings" @notifications="openNotifications"
    /></template>
  </UPopover>
</template>
