<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { Picture } from './picture';
import PreviewPicture from './PreviewPicture.vue';

const { board } = defineProps<{ board: Id }>();

const text = useText();
const frame = useTemplateRef<HTMLElement>('frame');
const picture = shallowRef<Picture | null>(null);
const isEmpty = shallowRef(false);

async function load(): Promise<void> {
  try {
    // Knows every kind of object, which is too much for the first moment.
    const { loadPicture } = await import('./picture');
    picture.value = await loadPicture(board);
    isEmpty.value = picture.value === null;
  } catch {
    // The card stays useful without its picture.
  }
}

// Long lists load only what comes into view.
let observer: IntersectionObserver | undefined;
onMounted(() => {
  observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer?.disconnect();
      void load();
    },
    { rootMargin: '300px' },
  );
  if (frame.value !== null) observer.observe(frame.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <div ref="frame" class="preview overflow-hidden bg-canvas">
    <PreviewPicture v-if="picture" :picture="picture" />
    <p v-else-if="isEmpty" class="grid size-full place-items-center text-small text-ink-soft">
      {{ text('overview.previewEmpty') }}
    </p>
  </div>
</template>

<style scoped>
.preview {
  background-image: radial-gradient(var(--sr-color-grid-dot) 1px, transparent 1px);
  background-size: 20px 20px;
}
</style>
