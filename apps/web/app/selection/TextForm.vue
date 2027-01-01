<script setup lang="ts">
import type { ObjectOf } from '@zukumi/model';
import { pluginNames } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { isPluginOn } from '~/session/plugins';
import FormChoice from './FormChoice.vue';
import { sharedValue, type ChangeByKind } from './properties';
import { sharedStyle } from './shared-style';
import TextSizeChoice from './TextSizeChoice.vue';

/** What the signs in texts mean, and the way between writing them and seeing what they lead to. */
const {
  texts,
  isWritten,
  side = 'top',
} = defineProps<{
  texts: readonly ObjectOf<'text'>[];
  isWritten?: boolean;
  /** Where panels have room. */
  side?: 'top' | 'bottom';
}>();
const emit = defineEmits<{
  change: [values: ChangeByKind['text']];
  resize: [fontSize: number];
  turn: [];
  step: [by: 1 | -1];
}>();
/** More about the form that is chosen. */
defineSlots<{ default?: () => unknown }>();
const text = useText();

const plugin = computed(() => pluginNames.find((name) => name === sharedValue(texts, 'readAs')));
const isRead = computed(() => plugin.value !== undefined && isPluginOn(plugin.value));
</script>

<template>
  <FormChoice :texts="texts" :side="side" @choose="emit('change', { readAs: $event })" />
  <slot />
  <!-- Before the sizes, because a phone only shows the beginning of the bar. -->
  <BarButton
    v-if="isRead && texts.length === 1"
    :label="text(isWritten ? 'text.view' : 'text.write')"
    @click="emit('turn')"
  >
    <span class="flex items-center gap-1.5 text-small whitespace-nowrap">
      <AppIcon :name="isWritten ? 'shown' : 'pencil'" />
      <span class="max-sm:hidden">{{ text(isWritten ? 'text.view' : 'text.write') }}</span>
    </span>
  </BarButton>
  <!-- Beside the tools for plain words there is no room for more. -->
  <TextSizeChoice
    v-if="!isWritten || plugin !== undefined"
    :side="side"
    :chosen="sharedStyle(texts).fontSize"
    @choose="emit('resize', $event)"
    @step="emit('step', $event)"
  />
</template>
