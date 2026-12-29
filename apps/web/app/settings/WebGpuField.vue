<script setup lang="ts">
import { offersWebGpu } from '@zukumi/engine/web-gpu';
import { chooseWebGpu, hasWebGpuFailed, usesWebGpu } from './web-gpu';

/** The only setting that belongs to the device. It is missing where it would have no effect. */
const text = useText();
const { locale } = useI18n();

const isOffered = shallowRef<boolean | null>(null);
/** What somebody has switched on can be switched off again and says why it does nothing. */
const isShown = computed(() => isOffered.value === true || usesWebGpu.value);
const hint = computed(() => {
  if (isOffered.value === false) return text('mySpace.webGpu.missing');
  return text(hasWebGpuFailed.value ? 'mySpace.webGpu.failed' : 'mySpace.webGpu.hint');
});

onMounted(async () => {
  isOffered.value = await offersWebGpu();
});
</script>

<template>
  <USwitch
    v-if="isShown"
    :key="locale"
    :ui="{ label: 'min-h-0 pointer-coarse:min-h-0' }"
    :model-value="usesWebGpu"
    :label="text('mySpace.webGpu.label')"
    :description="hint"
    @update:model-value="chooseWebGpu"
  />
</template>
