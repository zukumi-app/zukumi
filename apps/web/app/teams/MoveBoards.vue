<script setup lang="ts">
import { rightSchema, type Id, type Right } from '@zukumi/model';
import type { BoardSummary, PlaceChange, PlacePreviews } from '@zukumi/model/service';
import DialogFrame from '~/look/DialogFrame.vue';
import { choiceOf, placeKey } from './place-choices';
import { previewPlaces } from './routes';
import { useMoveEffects } from './use-move-effects';
import { usePlaceChoice } from './use-place-choice';

/** Takes several boards to the same place and says before for each who gains and loses access. */
const { boards } = defineProps<{ boards: readonly BoardSummary[] }>();
const emit = defineEmits<{ move: [boards: BoardSummary[], place: PlaceChange]; close: [] }>();

const text = useText();
const problemText = useProblemText();
const formats = useFormats();
const effectsOf = useMoveEffects();

const asShown = 'as_shown';

const problem = shallowRef<unknown>(null);
const previews = shallowRef<PlacePreviews['previews'] | null>(null);
/** For all boards alike. Otherwise each keeps its own, which its line names. */
const memberDefault = shallowRef<Right | typeof asShown>(asShown);
const [first] = boards;
const { place, placeItems, project, projectItems, projects, choice, choosePlace } = usePlaceChoice(
  first === undefined ? { type: 'personal' } : choiceOf(first.place),
  (error) => {
    problem.value = error;
  },
);

const target = computed<PlaceChange>(() =>
  choice.value.type === 'team' && memberDefault.value !== asShown
    ? { ...choice.value, memberDefault: memberDefault.value }
    : choice.value,
);
/** The others are there already. */
const elsewhere = computed(() =>
  boards.filter((board) => placeKey(choiceOf(board.place)) !== placeKey(choice.value)),
);
const byBoard = computed(
  () =>
    new Map<Id, PlacePreviews['previews'][number]['preview']>(
      previews.value?.map(({ board, preview }) => [board, preview]),
    ),
);
const movable = computed(() =>
  elsewhere.value.flatMap((board) => {
    const preview = byBoard.value.get(board.id);
    return preview === undefined || preview === null ? [] : [{ board, preview }];
  }),
);
const refused = computed(() => elsewhere.value.filter(({ id }) => byBoard.value.get(id) === null));
/** Many boards take a moment, because the server looks at each of them. */
const isChecking = computed(
  () => elsewhere.value.length > 0 && previews.value === null && problem.value === null,
);
const rightItems = computed(() => [
  { value: asShown, label: text('teams.moveAll.asShown') } as const,
  ...rightSchema.options.map((value) => ({ value, label: text(`share.rights.${value}`) })),
]);
const refusedNames = computed(() =>
  new Intl.ListFormat(formats.value).format(refused.value.map(({ name }) => name)),
);

watch(
  target,
  async (asked) => {
    previews.value = null;
    problem.value = null;
    const wanted = elsewhere.value.map(({ id }) => id);
    if (wanted.length === 0) return;
    try {
      const answer = await previewPlaces(wanted, asked);
      if (target.value === asked) previews.value = answer;
    } catch (error) {
      if (target.value === asked) problem.value = error;
    }
  },
  { immediate: true },
);

function move(): void {
  if (movable.value.length === 0) return;
  emit(
    'move',
    movable.value.map(({ board }) => board),
    target.value,
  );
}
</script>

<template>
  <DialogFrame
    :title="text('teams.moveAll.title', { count: boards.length })"
    @close="emit('close')"
  >
    <form class="flex flex-col gap-4" @submit.prevent="move">
      <UFormField :label="text('teams.move.place')">
        <USelect
          :model-value="place"
          :items="placeItems"
          class="w-full"
          @update:model-value="choosePlace"
        />
      </UFormField>
      <UFormField v-if="projects && projects.length > 0" :label="text('teams.move.project')">
        <USelect v-model="project" :items="projectItems" class="w-full" />
      </UFormField>
      <UFormField
        v-if="choice.type === 'team'"
        :label="text('teams.move.memberDefault')"
        :description="text('teams.move.memberDefaultHint')"
      >
        <USelect v-model="memberDefault" :items="rightItems" class="w-full" />
      </UFormField>
      <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
      <p v-if="isChecking" role="status" class="late text-ink-soft">
        {{ text('teams.moveAll.checking') }}
      </p>
      <p v-if="elsewhere.length === 0" class="text-ink-soft">{{ text('teams.moveAll.there') }}</p>
      <ul
        v-if="movable.length > 0"
        tabindex="0"
        :aria-label="text('teams.moveAll.effects')"
        class="flex max-h-52 flex-col gap-3 overflow-y-auto text-small"
      >
        <li v-for="{ board, preview } in movable" :key="board.id" class="break-words">
          <span class="block text-label"
            ><bdi>{{ board.name }}</bdi></span
          >
          <span v-for="effect in effectsOf(preview)" :key="effect" class="block">{{ effect }}</span>
          <span v-if="preview.memberDefault" class="block text-ink-soft">
            {{
              text('teams.moveAll.default', {
                right: text(`share.rights.${preview.memberDefault}`),
              })
            }}
          </span>
        </li>
      </ul>
      <p v-if="refused.length > 0" class="text-small break-words">
        {{ text('teams.moveAll.refused', { count: refused.length, names: refusedNames }) }}
      </p>
      <p class="text-small text-ink-soft">{{ text('teams.move.noUndo') }}</p>
      <div class="flex flex-wrap gap-2">
        <UButton
          type="submit"
          :label="text('teams.moveAll.now', { count: movable.length })"
          :disabled="movable.length === 0"
        />
        <UButton
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          @click="emit('close')"
        />
      </div>
    </form>
  </DialogFrame>
</template>
