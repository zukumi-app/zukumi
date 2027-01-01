<script setup lang="ts">
import type { PluginName } from '@zukumi/model/service';
import { pluginPictures } from './plugin-pictures';
import { usePluginTexts } from './use-plugin-texts';

/** One plugin, and whether it is on for everybody. */
const { plugin, isOn, isSaving } = defineProps<{
  plugin: PluginName;
  isOn: boolean;
  isSaving: boolean;
}>();
const emit = defineEmits<{ choose: [isOn: boolean] }>();

const textsOf = usePluginTexts();
const texts = computed(() => textsOf(plugin));
</script>

<template>
  <li class="flex flex-col overflow-hidden rounded-lg border border-line bg-raised">
    <!-- Drawn from its file into the page, so that it takes the colours of the scheme. -->
    <svg viewBox="0 0 320 160" class="w-full border-b border-line bg-sunken" aria-hidden="true">
      <use :href="`${pluginPictures[plugin]}#picture`" />
    </svg>
    <div class="flex flex-1 flex-col gap-3 p-4">
      <USwitch
        :model-value="isOn"
        :loading="isSaving"
        :label="texts.name"
        :description="texts.description"
        :ui="{ root: 'items-start', label: 'min-h-0 pointer-coarse:min-h-0' }"
        @update:model-value="emit('choose', $event)"
      />
      <p class="text-small text-ink-soft">{{ texts.reach }}</p>
    </div>
  </li>
</template>
