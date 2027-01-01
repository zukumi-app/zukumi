<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { addressFrom, openAddress } from './address';
import type { TextCommand } from './text-commands';

/** Asks where the marked text leads. */
const { link } = defineProps<{ link: string | null }>();
const emit = defineEmits<{ run: [command: TextCommand] }>();
const text = useText();
const root = useTemplateRef<HTMLElement>('root');
const address = shallowRef('');
const isWrong = shallowRef(false);

function begin(): void {
  address.value = link ?? '';
  isWrong.value = false;
  void nextTick(() => {
    root.value?.querySelector('input')?.select();
  });
}

function save(): void {
  const href = addressFrom(address.value);
  isWrong.value = href === null;
  if (href !== null) emit('run', { type: 'link', href });
}

defineExpose({ begin });
</script>

<template>
  <form ref="root" class="flex flex-col gap-1.5" @submit.prevent="save">
    <div class="flex items-center gap-1.5">
      <!-- The only thing here that takes the focus from the text. -->
      <div class="min-w-0 flex-1" @pointerdown.stop @mousedown.stop>
        <UInput
          v-model="address"
          class="w-full"
          :aria-label="text('formatting.address')"
          :placeholder="text('formatting.address')"
          :aria-invalid="isWrong"
          aria-describedby="link-problem"
          autocomplete="off"
          inputmode="url"
        />
      </div>
      <UButton type="submit" size="md" :label="text('formatting.saveLink')" />
      <BarButton
        v-if="link !== null"
        :label="text('formatting.openLink')"
        @click="openAddress(link)"
      >
        <AppIcon name="outside" />
      </BarButton>
      <BarButton
        v-if="link !== null"
        :label="text('formatting.removeLink')"
        @click="emit('run', { type: 'link', href: null })"
      >
        <AppIcon name="close" />
      </BarButton>
    </div>
    <p v-if="isWrong" id="link-problem" role="alert" class="text-small text-danger">
      {{ text('formatting.wrongAddress') }}
    </p>
  </form>
</template>
