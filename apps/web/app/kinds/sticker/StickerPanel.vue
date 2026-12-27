<script setup lang="ts">
import { emojiOf, stickerNames, type StickerName } from '@zukumi/model';
import { sourceLanguage } from '~~/i18n/languages';
import { useFocusFirst } from '~/look/focus-first';
import { useRovingFocus } from '~/look/roving-focus';
import type { DragOutListeners } from '~/toolbar/drag-out';
import { findStickers, nameIn, type StickerTexts } from './sticker-names';

/** All stickers. It stays open, because one rarely comes alone. */
const { listenersFor } = defineProps<{
  listenersFor: (sticker: StickerName) => DragOutListeners;
}>();
const emit = defineEmits<{ choose: [sticker: StickerName] }>();

/** As many as fit next to each other on a narrow phone. */
const columns = 6;

const text = useText();
const { t } = useI18n();
const { $areas } = useNuxtApp();
const search = shallowRef('');
useFocusFirst(useTemplateRef<HTMLElement>('panel'));
const grid = useTemplateRef<HTMLElement>('grid');
const roving = useRovingFocus(grid, columns);

const own = computed(() => tableOf((key) => text(key)));
/** Empty until the table is there. The search in the own language does not wait for it. */
const english = shallowRef<StickerTexts[]>([]);
void $areas
  .need(['stickers'], sourceLanguage)
  .then(() => {
    english.value = [tableOf((key) => t(key, {}, { locale: sourceLanguage }))];
  })
  .catch(() => undefined);
const found = computed(() => findStickers(search.value, [own.value, ...english.value]));

function tableOf(translate: (key: `sticker.${StickerName}`) => string): StickerTexts {
  const texts = stickerNames.map((name) => [name, translate(`sticker.${name}`)] as const);
  return Object.fromEntries(texts) as StickerTexts;
}

function chooseFirst(): void {
  const [first] = found.value;
  if (first !== undefined) emit('choose', first);
}
</script>

<template>
  <div
    ref="panel"
    role="group"
    :aria-label="text('tools.sticker')"
    class="floating flex max-w-full flex-col gap-2 p-3"
  >
    <UInput
      v-model="search"
      type="search"
      :placeholder="text('insert.search')"
      :aria-label="text('insert.search')"
      @keydown.enter.prevent="chooseFirst"
    />
    <div
      ref="grid"
      role="group"
      :aria-label="text('insert.stickers')"
      class="stickers grid gap-1 overflow-y-auto p-1"
      :style="{ gridTemplateColumns: `repeat(${columns}, minmax(40px, 48px))` }"
      @keydown="roving.onKeydown"
      @focusin="roving.onFocusin"
    >
      <button
        v-for="sticker in found"
        :key="sticker"
        type="button"
        class="sticker grid place-items-center rounded-sm hover:bg-hover"
        :aria-label="nameIn(own, sticker)"
        :title="nameIn(own, sticker)"
        v-bind="listenersFor(sticker)"
        @click="emit('choose', sticker)"
      >
        {{ emojiOf(sticker) }}
      </button>
    </div>
    <p class="px-2 text-small text-ink-soft empty:hidden" role="status">
      {{ found.length === 0 ? text('insert.nothing', { search }) : '' }}
    </p>
  </div>
</template>

<style scoped>
/* Only whole rows, with room for the ring around the sticker in focus. The edge fades while more follow. */
.stickers {
  --row: 52px;
  background:
    linear-gradient(transparent, var(--sr-color-raised) 70%) 0 100% / 100% 24px no-repeat local,
    linear-gradient(to top, var(--sr-color-shadow-near), transparent) 0 100% / 100% 12px no-repeat
      scroll;
  max-block-size: calc(round(down, 40dvh, var(--row)) + 4px);
  scroll-padding: 4px;
}

.sticker {
  block-size: 48px;
  font-size: 28px;
  line-height: 1;
  touch-action: none;
  user-select: none;
}
</style>
