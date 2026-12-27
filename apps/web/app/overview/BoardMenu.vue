<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';

type Command = 'rename' | 'move' | 'duplicate' | 'trash';

/** What else can be done with a board. Stands at the button that opened it. */
const { at, commands } = defineProps<{ at: HTMLElement; commands: readonly Command[] }>();
const emit = defineEmits<{ close: []; choose: [command: Command] }>();
const text = useText();

let takesFocus = true;

const items = computed<DropdownMenuItem[]>(() =>
  commands.map((command) => ({
    label: text(`boards.menu.${command}`),
    onSelect: () => {
      // The button disappears together with the card.
      takesFocus = command !== 'trash';
      emit('choose', command);
    },
  })),
);

/** The menu itself has no button to return to. */
function returnFocus(event: Event): void {
  event.preventDefault();
  if (takesFocus) at.focus();
}
</script>

<template>
  <UDropdownMenu
    :open="true"
    :modal="false"
    :items="items"
    :content="{ reference: at, align: 'end', onCloseAutoFocus: returnFocus }"
    @update:open="emit('close')"
  >
    <span class="hidden" aria-hidden="true" />
  </UDropdownMenu>
</template>
