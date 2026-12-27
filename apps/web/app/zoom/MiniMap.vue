<script setup lang="ts">
/** The whole board in small. The engine draws it and follows the pointer on it. */
const { attach } = defineProps<{ attach: (canvas: HTMLCanvasElement) => () => void }>();
const text = useText();
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
let detach: (() => void) | undefined;

onMounted(() => {
  if (canvas.value !== null) detach = attach(canvas.value);
});
onBeforeUnmount(() => detach?.());
</script>

<template>
  <div class="floating pointer-events-auto overflow-hidden">
    <canvas
      ref="canvas"
      role="img"
      :aria-label="text('zoom.mapHint')"
      class="block h-36 w-52 touch-none"
    />
  </div>
</template>
