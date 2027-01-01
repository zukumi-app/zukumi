<script setup lang="ts">
import { inkColors } from '@zukumi/model';
import BarButton from '~/look/BarButton.vue';
import { useOffered } from '~/settings/use-offered';
import { offeredSwitches } from '~/writing/offered-switches';
import { textIcons } from '~/writing/text-icons';
import TextIcon from '~/writing/TextIcon.vue';
import BarPopover from './BarPopover.vue';
import ColorChoice from './ColorChoice.vue';
import { inkToken, paperInkToken } from './colors';
import { switchesInUse, type WordLook, type WordLookChange } from './text-style';

/** How words look as a whole, without writing in them. What differs among them can be seen. */
const { look, hasColor, isOnPaper } = defineProps<{
  look: WordLook;
  side: 'top' | 'bottom';
  hasColor: boolean;
  isOnPaper?: boolean;
}>();
const emit = defineEmits<{ change: [change: WordLookChange] }>();
/** More about the same words, ahead of the rest. */
defineSlots<{ default?: () => unknown }>();
const text = useText();
/** Letters stand for letters in every language here, like the signs of the other buttons. */
const sample = 'Aa';
const offered = useOffered();
const shownSwitches = computed(() => offeredSwitches(offered, switchesInUse(look)));
</script>

<template>
  <BarPopover :side="side" :label="text('text.look')">
    <template #button
      ><span class="text-label" aria-hidden="true">{{ sample }}</span></template
    >
    <slot />
    <div role="group" :aria-label="text('formatting.tools')" class="flex gap-1">
      <BarButton
        v-for="name in shownSwitches"
        :key="name"
        :label="text(`formatting.${name}`)"
        :pressed="look.switches[name]"
        @click="emit('change', { type: 'switch', name, isOn: look.switches[name] !== true })"
      >
        <TextIcon :path="textIcons[name]" />
      </BarButton>
    </div>
    <ColorChoice
      v-if="hasColor"
      is-panel
      :colors="inkColors"
      :label="text('text.color')"
      :token-of="isOnPaper ? paperInkToken : inkToken"
      :chosen="look.color === null ? 'ink' : look.color"
      usual="ink"
      @choose="emit('change', { type: 'color', color: $event === 'ink' ? null : $event })"
    />
  </BarPopover>
</template>
