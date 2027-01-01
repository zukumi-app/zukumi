<script setup lang="ts">
import { isAvailable, type CommandContext } from '~/commands/command';
import AppIcon from '~/look/AppIcon.vue';
import { useFocusFirst } from '~/look/focus-first';
import { linkIn, targetOf } from '~/kinds/link_card/link-address';
import { isPluginOn } from '~/session/plugins';
import { toolCommands } from '~/toolbar/chosen-tools';
import { isByKey } from '~/toolbar/tool-drag';
import { isOffered, isUseful, type BuildingBlock } from './building-blocks';
import { insertItems } from './insert-list';
import { useBlockTexts } from './use-block-texts';

/** Everything that the toolbar does not show right now. */
const { inBar, context } = defineProps<{
  /** Tools the toolbar shows. */
  inBar: readonly string[];
  /** Decides which tools are there. */
  context: CommandContext;
}>();
const emit = defineEmits<{
  insert: [block: BuildingBlock, byKey: boolean];
  link: [url: string];
  /** The person wants other tools in the toolbar. */
  adjust: [];
}>();
const text = useText();

useFocusFirst(useTemplateRef<HTMLElement>('panel'));
const search = shallowRef('');
const textsOf = useBlockTexts();
const found = computed(() =>
  insertItems(search.value, textsOf, inBar).filter(({ id }) => {
    const command = toolCommands.find(({ action }) => action.tool === id);
    const isThere = command === undefined || isAvailable(command, context);
    return isThere && isUseful(id, isPluginOn);
  }),
);
const isSearching = computed(() => search.value.trim() !== '');

/** An address in place of a search. */
const link = computed(() => (isOffered('link_card') ? linkIn(search.value) : null));

/** Enter takes the first entry, so that two or three letters are enough. */
function insertFirst(): void {
  if (link.value !== null) {
    emit('link', link.value);
    return;
  }
  const [first] = found.value;
  if (first !== undefined) emit('insert', first.id, true);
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
    <!-- A low window leaves less than nothing beside the bars. Two entries stay, and the bars scroll. -->
    <ul
      v-else-if="found.length > 0"
      class="max-h-[max(5.5rem,min(60dvh,calc(100dvh-18rem)))] overflow-y-auto"
    >
      <li v-for="item in found" :key="item.id">
        <button
          type="button"
          class="entry"
          :data-tool="item.id"
          @click="emit('insert', item.id, isByKey($event))"
        >
          <AppIcon :name="item.icon" />
          <span class="min-w-0 flex-1">{{ item.label }}</span>
          <span v-if="item.isInBar" class="text-small text-ink-soft">{{
            text('insert.inBar')
          }}</span>
        </button>
      </li>
    </ul>
    <button
      v-if="!isSearching"
      type="button"
      class="entry border-t border-line"
      @click="emit('adjust')"
    >
      <AppIcon name="settings" />
      {{ text('insert.adjust') }}
    </button>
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
