<script setup lang="ts">
import type { Engine } from '@zukumi/engine';
import type { BoardObject, DocumentView, Id, Language } from '@zukumi/model';
import { engineLabels, nothingMore } from '~/board/labels';
import { isMac } from '~/keyboard/platform';
import { PictureSource } from '~/media/picture-source';
import { currentMe } from '~/session/session';
import { templatesFrom } from '~/toolbar/templates';

/** Objects on a canvas of their own, to look at. Moving and zooming work as on the board. */
const { board, objects, language } = defineProps<{
  /** Its pictures are shown. */
  board: Id;
  objects: readonly BoardObject[];
  language: Language;
}>();
const emit = defineEmits<{ failed: [error: unknown] }>();

const text = useText();
const dayOf = useDayName();
const colorMode = useColorMode();
const host = useTemplateRef<HTMLElement>('host');
const pictures = new PictureSource(board, () => undefined);
let engine: Engine | null = null;
let isGone = false;

const theme = () => (colorMode.value === 'dark' ? 'dark' : 'light');

function documentOf(shown: readonly BoardObject[]): DocumentView {
  const byId = new Map(shown.map((object) => [object.id, object]));
  return { size: byId.size, get: (id) => byId.get(id), ids: () => byId.keys() };
}

async function start(element: HTMLElement): Promise<void> {
  const preferences = currentMe.value?.preferences;
  if (preferences === undefined) return;
  const { createEngine, loadHyphenate, loadLaterParts } = await import('@zukumi/engine');
  const [hyphenate] = await Promise.all([loadHyphenate(language), loadLaterParts()]);
  if (isGone) return;
  engine = createEngine({
    host: element,
    loadMedia: (media) => pictures.load(media),
    theme: theme(),
    reducedMotion: true,
    wheel: preferences.wheel,
    notePaper: preferences.notePaper,
    addKey: isMac ? 'meta' : 'control',
    eraser: 'whole',
    readOnly: true,
    boardLanguage: language,
    hyphenate,
    templates: templatesFrom(preferences.toolDefaults),
    labels: engineLabels(text, { ...nothingMore, dayOf }),
    newId: () => crypto.randomUUID(),
    // There is nothing to change here.
    onIntent: () => undefined,
    onState: () => undefined,
  });
  engine.setDocument(documentOf(objects));
  engine.camera.show('all');
}

watch(
  () => colorMode.value,
  () => engine?.update({ theme: theme() }),
);
onMounted(() => {
  if (host.value === null) return;
  start(host.value).catch((error: unknown) => {
    emit('failed', error);
  });
});
onBeforeUnmount(() => {
  isGone = true;
  pictures.stop();
  engine?.destroy();
});
</script>

<template>
  <div ref="host" class="board-canvas relative bg-canvas" :lang="language" />
</template>
