<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import { useFocusFirst } from '~/look/focus-first';
import { linkIn, targetOf } from '~/kinds/link_card/link-address';
import { loadTemplates } from '~/templates/routes';
import type { Template } from '@zukumi/model';
import { languages, sourceLanguage } from '~~/i18n/languages';
import { isOffered, type BuildingBlock } from './building-blocks';
import { insertItems } from './insert-list';
import { useTemplateProblem } from '~/templates/use-template-problem';
import { useBlockTexts } from './use-block-texts';

/** Everything that has no place of its own in the toolbar. */
const { useTemplate, canPoint } = defineProps<{
  /** Puts a template on the board. The panel stays open until that has worked. */
  useTemplate: (template: Template) => Promise<void>;
  /** The laser pointer is missing otherwise. */
  canPoint: boolean;
}>();
const emit = defineEmits<{
  insert: [block: BuildingBlock];
  link: [url: string];
}>();
const text = useText();
const { locale } = useI18n();
const explain = useTemplateProblem();

useFocusFirst(useTemplateRef<HTMLElement>('panel'));
const search = shallowRef('');
const textsOf = useBlockTexts();
const templates = shallowRef<readonly Template[]>([]);
// The blocks do not wait for them. Without an answer, the entry for all templates says why.
loadTemplates(languages.find(({ code }) => code === locale.value)?.code ?? sourceLanguage)
  .then((loaded) => {
    templates.value = loaded;
  })
  .catch(() => undefined);
const found = computed(() =>
  insertItems(search.value, templates.value, textsOf).filter(
    ({ id }) => canPoint || id !== 'laser',
  ),
);
type Found = (typeof found.value)[number];

/** An address in place of a search. */
const link = computed(() => (isOffered('link_card') ? linkIn(search.value) : null));

const isBusy = shallowRef(false);
const problem = shallowRef('');

async function insert({ what }: Found): Promise<void> {
  if (what.type === 'block') {
    emit('insert', what.block);
    return;
  }
  if (isBusy.value) return;
  isBusy.value = true;
  problem.value = '';
  try {
    await useTemplate(what.template);
  } catch (error) {
    problem.value = explain(error);
  } finally {
    isBusy.value = false;
  }
}

/** Enter takes the first entry, so that two or three letters are enough. */
function insertFirst(): void {
  if (link.value !== null) {
    emit('link', link.value);
    return;
  }
  const [first] = found.value;
  if (first !== undefined) void insert(first);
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
        <button type="button" class="entry" @click="insert(item)">
          <AppIcon :name="item.icon" />
          {{ item.label }}
        </button>
      </li>
    </ul>
    <p v-if="problem" role="alert" class="px-2 text-small">{{ problem }}</p>
    <p class="px-2 text-small text-ink-soft empty:hidden" role="status">
      {{ link === null && found.length === 0 ? text('insert.nothing', { search }) : '' }}
    </p>
  </div>
</template>

<style scoped>
.entry {
  display: flex;
  min-block-size: 40px;
  align-items: center;
  border-radius: var(--sr-rounded-sm);
  gap: 12px;
  inline-size: 100%;
  padding-inline: 8px;
  text-align: start;
}

.entry:hover {
  background: var(--sr-color-hover);
}

@media (pointer: coarse) {
  .entry {
    min-block-size: 44px;
  }
}
</style>
