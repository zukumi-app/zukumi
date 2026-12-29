<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import { useFocusFirst } from '~/look/focus-first';
import { linkIn, targetOf } from '~/kinds/link_card/link-address';
import { isOffered, type BuildingBlock } from './building-blocks';
import { insertItems } from './insert-list';
import { useBlockTexts } from './use-block-texts';

/** Everything that has no place of its own in the toolbar. */
const { canPoint } = defineProps<{
  /** The laser pointer is missing otherwise. */
  canPoint: boolean;
}>();
const emit = defineEmits<{
  insert: [block: BuildingBlock];
  link: [url: string];
}>();
const text = useText();

useFocusFirst(useTemplateRef<HTMLElement>('panel'));
const search = shallowRef('');
const textsOf = useBlockTexts();
const found = computed(() =>
  insertItems(search.value, textsOf).filter(({ id }) => canPoint || id !== 'laser'),
);

/** An address in place of a search. */
const link = computed(() => (isOffered('link_card') ? linkIn(search.value) : null));

/** Enter takes the first entry, so that two or three letters are enough. */
function insertFirst(): void {
  if (link.value !== null) {
    emit('link', link.value);
    return;
  }
  const [first] = found.value;
  if (first !== undefined) emit('insert', first.id);
}
</script>

<template>
  <div
    ref="panel"
    role="group"
    :aria-label="text('insert.more')"
    class="floating flex w-72 max-w-full flex-col gap-2 p-3"
  >
    <UInput
      v-model="search"
      type="search"
      :placeholder="text('insert.search')"
      :aria-label="text('insert.search')"
      @keydown.enter.prevent="insertFirst"
    />
    <button v-if="link !== null" type="button" class="entry" @click="emit('link', link)">
      <AppIcon name="link" />
      <span class="truncate">{{ text('insert.linkTo', { target: targetOf(link) }) }}</span>
    </button>
    <ul v-else-if="found.length > 0" class="max-h-[min(60dvh,calc(100dvh-15rem))] overflow-y-auto">
      <li v-for="item in found" :key="item.id">
        <button type="button" class="entry" @click="emit('insert', item.id)">
          <AppIcon :name="item.icon" />
          {{ item.label }}
        </button>
      </li>
    </ul>
    <p class="px-2 text-small text-ink-soft empty:sr-only" role="status">
      {{ link === null && found.length === 0 ? text('insert.nothing', { search }) : '' }}
    </p>
  </div>
</template>

<style scoped>
.entry {
  display: flex;
  min-block-size: 40px;
  align-items: center;
  border-radius: var(--zk-rounded-sm);
  gap: 12px;
  inline-size: 100%;
  padding-inline: 8px;
  text-align: start;
}

.entry:hover {
  background: var(--zk-color-hover);
}

@media (pointer: coarse) {
  .entry {
    min-block-size: 44px;
  }
}
</style>
