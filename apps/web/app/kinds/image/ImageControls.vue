<script setup lang="ts">
import { limits, type ObjectOf, type Operation } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import BarPopover from '~/selection/BarPopover.vue';

/** What only pictures have: another file, a part of it, and words for those who do not see it. */
const { image, side } = defineProps<{ image: ObjectOf<'image'>; side: 'top' | 'bottom' }>();
const emit = defineEmits<{ change: [operations: Operation[]]; replace: []; crop: [] }>();
const text = useText();

const alternative = shallowRef(image.props.alternative);
const isMissing = computed(() => image.props.alternative === '');

watch(
  () => image.props.alternative,
  (changed) => {
    alternative.value = changed;
  },
);

function save(close: () => void): void {
  // The property is a single line.
  const words = alternative.value.replaceAll(/\s+/g, ' ').trim();
  if (words !== image.props.alternative) {
    emit('change', [{ op: 'set', object: image.id, props: { alternative: words } }]);
  }
  close();
}
</script>

<template>
  <BarPopover :side="side" :label="text(isMissing ? 'picture.addWords' : 'picture.words')">
    <template #button>
      <span class="px-1 text-small whitespace-nowrap">
        {{ text(isMissing ? 'picture.addWords' : 'picture.words') }}
      </span>
    </template>
    <template #default="{ close }">
      <form class="flex w-72 flex-col gap-3" @submit.prevent="save(close)">
        <UFormField :label="text('picture.words')" :help="text('picture.wordsHint')">
          <UTextarea
            v-model="alternative"
            :rows="3"
            :maxlength="limits.alternativeCharacters"
            class="w-full"
          />
        </UFormField>
        <div><UButton type="submit" :label="text('picture.save')" /></div>
      </form>
    </template>
  </BarPopover>
  <BarButton :label="text('picture.crop')" aria-haspopup="dialog" @click="emit('crop')">
    <AppIcon name="crop" />
  </BarButton>
  <BarButton :label="text('picture.replace')" @click="emit('replace')">
    <AppIcon name="swap" />
  </BarButton>
</template>
