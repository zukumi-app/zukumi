<script setup lang="ts">
/** Says why something is missing, and how to get it after all. */
withDefaults(defineProps<{ title?: string | undefined; reason: string }>(), { title: undefined });
const emit = defineEmits<{ retry: [] }>();
const text = useText();
</script>

<template>
  <div role="alert" class="flex flex-col items-start gap-3">
    <h3 v-if="title" class="text-label">{{ title }}</h3>
    <p>{{ reason }}</p>
    <UButton
      color="neutral"
      variant="outline"
      :label="text('common.retry')"
      @click="emit('retry')"
    />
  </div>
</template>
