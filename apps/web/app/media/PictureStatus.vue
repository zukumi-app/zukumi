<script setup lang="ts">
import type { PictureUpload } from './picture-uploads';

/** What happens to the pictures a person has added, and what to do if one is not accepted. */
const { uploads, preparing } = defineProps<{
  uploads: readonly PictureUpload[];
  preparing: number;
}>();
const emit = defineEmits<{ retry: []; discard: [] }>();
const text = useText();

const failed = computed(() => uploads.filter(({ status }) => status === 'failed'));
const underWay = computed(() => uploads.length - failed.value.length);
const current = computed(() => uploads.find(({ status }) => status === 'uploading'));

const state = computed(() => {
  if (current.value !== undefined) return text('picture.sending', { count: underWay.value });
  if (underWay.value > 0) return text('picture.waiting', { count: underWay.value });
  return preparing > 0 ? text('picture.preparing', { count: preparing }) : '';
});

const known = ['forbidden', 'quota_exceeded', 'payload_too_large'] as const;
const reasons = computed(() => {
  const codes = failed.value.map(
    ({ problem }) => known.find((code) => code === problem) ?? ('other' as const),
  );
  return [...new Set(codes)].map((code) => text(`picture.reason.${code}`));
});
</script>

<template>
  <div
    v-if="state !== '' || failed.length > 0"
    class="floating pointer-events-auto flex max-w-md flex-col gap-2 px-4 py-3 text-small"
  >
    <p role="status" class="empty:hidden">{{ state }}</p>
    <progress
      v-if="current"
      class="h-1.5 w-full"
      max="1"
      :value="current.progress"
      :aria-label="text('picture.progress')"
    />
    <div v-if="failed.length > 0" role="alert" class="flex flex-col gap-2">
      <p>{{ text('picture.failed', { count: failed.length }) }}</p>
      <p v-for="reason in reasons" :key="reason">{{ reason }}</p>
      <div class="flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          :label="text('common.retry')"
          @click="emit('retry')"
        />
        <UButton
          color="neutral"
          variant="ghost"
          :label="text('picture.discard')"
          @click="emit('discard')"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
progress {
  overflow: hidden;
  border: 0;
  border-radius: var(--sr-rounded-full);
  appearance: none;
  background: var(--sr-color-sunken);
}

progress::-webkit-progress-bar {
  background: var(--sr-color-sunken);
}

progress::-webkit-progress-value {
  background: var(--sr-color-fill);
}

progress::-moz-progress-bar {
  background: var(--sr-color-fill);
}
</style>
