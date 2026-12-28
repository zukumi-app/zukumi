<script setup lang="ts">
import type { Id, Point } from '@zukumi/model';
import type { ObjectInfo, ObjectStamp } from '@zukumi/model/service';
import { loadObjectInfo } from '~/api/routes';
import { usePersonName } from '~/people/use-person-name';

/** Who has created an object and who has changed it last. Asked for only now, and kept nowhere. */
const { at, board, object, isSaving } = defineProps<{
  at: Point;
  board: Id;
  object: Id;
  /** Whether own changes are still on their way. The server would answer without them. */
  isSaving: boolean;
}>();
const emit = defineEmits<{ close: [] }>();
const text = useText();
const formats = useFormats();
const personName = usePersonName();
const problemText = useProblemText();

const info = shallowRef<ObjectInfo | null>(null);
const problem = shallowRef<unknown>(null);
watch(
  () => isSaving,
  async (isStillSaving) => {
    if (isStillSaving) return;
    problem.value = null;
    try {
      info.value = await loadObjectInfo(board, object);
    } catch (error) {
      problem.value = error;
    }
  },
  { immediate: true },
);

function sentenceFor(what: 'created' | 'changed', stamp: ObjectStamp | null): string[] {
  if (stamp === null) return [];
  const format = new Intl.DateTimeFormat(formats.value, { dateStyle: 'long', timeStyle: 'short' });
  const moment = format.format(new Date(stamp.at));
  if (stamp.by !== null)
    return [text(`info.${what}.by`, { name: personName(stamp.by), at: moment })];
  return [text(`info.${what}.${stamp.isGuest ? 'byGuest' : 'at'}`, { at: moment })];
}

const sentences = computed(() => {
  if (problem.value !== null) return [problemText(problem.value)];
  if (info.value === null) return [text('common.loading')];
  const { created, changed, isFromTemplate } = info.value;
  const known = [
    ...(isFromTemplate ? [text('info.fromTemplate')] : sentenceFor('created', created)),
    ...sentenceFor('changed', changed),
  ];
  return known.length === 0 ? [text('info.nothing')] : known;
});
</script>

<template>
  <UPopover
    open
    :content="{
      align: 'start',
      side: 'bottom',
      sideOffset: 8,
      onCloseAutoFocus: (event: Event) => event.preventDefault(),
    }"
    @update:open="emit('close')"
  >
    <!-- Gives the panel its place and its name. -->
    <span
      class="absolute size-px overflow-hidden"
      :style="{ left: `${at.x}px`, top: `${at.y}px` }"
      aria-hidden="true"
      >{{ text('commands.info') }}</span
    >
    <template #content>
      <!-- Takes the focus, so that Escape closes it and readers begin with the first sentence. -->
      <div class="flex w-72 flex-col gap-2 p-4 outline-none" role="status" tabindex="0">
        <p v-for="sentence in sentences" :key="sentence" class="break-words">{{ sentence }}</p>
      </div>
    </template>
  </UPopover>
</template>
