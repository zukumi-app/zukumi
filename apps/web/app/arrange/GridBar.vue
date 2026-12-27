<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';

/** Lets the person try out how many columns a grid has. */
const { columns, most } = defineProps<{ columns: number; most: number }>();
const emit = defineEmits<{ choose: [columns: number]; confirm: []; cancel: [] }>();
const text = useText();
const confirming = useTemplateRef<{ $el: HTMLElement }>('confirming');

onMounted(() => {
  confirming.value?.$el.focus();
});
</script>

<template>
  <div
    role="group"
    :aria-label="text('commands.grid')"
    class="floating flex items-center gap-2 px-3 py-2"
    data-area="panel"
    @keydown.esc.stop="emit('cancel')"
  >
    <BarButton
      :label="text('arrange.fewer')"
      :disabled="columns === 1"
      @click="emit('choose', columns - 1)"
    >
      <AppIcon name="minus" />
    </BarButton>
    <p class="min-w-20 text-center text-label" aria-live="polite">
      {{ text('arrange.columns', { count: columns }) }}
    </p>
    <BarButton
      :label="text('arrange.more')"
      :disabled="columns === most"
      @click="emit('choose', columns + 1)"
    >
      <AppIcon name="add" />
    </BarButton>
    <UButton
      color="neutral"
      variant="ghost"
      :label="text('common.cancel')"
      @click="emit('cancel')"
    />
    <UButton ref="confirming" :label="text('arrange.confirm')" @click="emit('confirm')" />
  </div>
</template>
