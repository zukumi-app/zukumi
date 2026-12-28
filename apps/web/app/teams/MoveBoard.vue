<script setup lang="ts">
import { rightSchema, type Right } from '@zukumi/model';
import type { BoardSummary, PlaceChange, PlacePreview } from '@zukumi/model/service';
import DialogFrame from '~/look/DialogFrame.vue';
import { choiceOf, placeKey } from './place-choices';
import { previewPlace } from './routes';
import { useMoveEffects } from './use-move-effects';
import { useMoveRange } from './use-move-range';
import { usePlaceChoice } from './use-place-choice';

/** Takes a board to another place and says before who gains access and who loses it. */
const {
  board,
  to = null,
  areTeamsComing,
} = defineProps<{
  board: Pick<BoardSummary, 'id' | 'name' | 'place' | 'right'>;
  /** Where the board has been dropped, chosen from the start. */
  to?: PlaceChange | null;
  /** Not all places to choose from are known yet. */
  areTeamsComing?: boolean;
}>();
const emit = defineEmits<{ move: [place: PlaceChange]; close: [] }>();

const text = useText();
const problemText = useProblemText();
const effectsOf = useMoveEffects();

const now = choiceOf(board.place);
const problem = shallowRef<unknown>(null);
const {
  place,
  placeItems,
  project,
  projectItems,
  projects,
  choice: target,
  choosePlace: chooseTarget,
} = usePlaceChoice(to ?? now, (error) => {
  problem.value = error;
});
/** Chosen here. Until then the server says what applies. */
const memberDefault = shallowRef<Right | null>(null);
const preview = shallowRef<PlacePreview | null>(null);
/** Stays while the next preview is on its way, so that the field does not come and go. */
const shownDefault = shallowRef<Right | null>(null);

const staysInTeam = computed(() => now.type === 'team' && place.value === now.team);
const choice = computed<PlaceChange>(() =>
  target.value.type === 'team' && memberDefault.value !== null
    ? { ...target.value, memberDefault: memberDefault.value }
    : target.value,
);
const rightItems = computed(() =>
  rightSchema.options.map((value) => ({ value, label: text(`share.rights.${value}`) })),
);
const rangeOf = useMoveRange();
const range = computed(() => rangeOf(board));
const isElsewhere = computed(() => placeKey(choice.value) !== placeKey(now));

const effects = computed(() => (preview.value === null ? [] : effectsOf(preview.value)));

function choosePlace(chosen: string): void {
  chooseTarget(chosen);
  memberDefault.value = null;
  shownDefault.value = null;
}

watch(
  choice,
  async (asked) => {
    preview.value = null;
    problem.value = null;
    if (!isElsewhere.value) return;
    try {
      const answer = await previewPlace(board.id, asked);
      if (choice.value !== asked) return;
      preview.value = answer;
      shownDefault.value = answer.memberDefault;
    } catch (error) {
      if (choice.value === asked) problem.value = error;
    }
  },
  { immediate: true },
);
</script>

<template>
  <DialogFrame :title="text('teams.move.title', { board: board.name })" @close="emit('close')">
    <form class="flex flex-col gap-4" @submit.prevent="preview !== null && emit('move', choice)">
      <UFormField v-if="range === 'everywhere'" :label="text('teams.move.place')">
        <USelect
          :model-value="place"
          :items="placeItems"
          class="w-full"
          @update:model-value="choosePlace"
        />
      </UFormField>
      <p role="status" class="empty:sr-only">
        <span v-if="areTeamsComing" class="late text-ink-soft">{{
          text('teams.move.loading')
        }}</span>
      </p>
      <UFormField v-if="projects && projects.length > 0" :label="text('teams.move.project')">
        <USelect v-model="project" :items="projectItems" class="w-full" />
      </UFormField>
      <p v-else-if="projects && range === 'projects' && !areTeamsComing">
        {{ text('teams.move.noProjects') }}
      </p>
      <UFormField
        v-if="shownDefault !== null && !staysInTeam"
        :label="text('teams.move.memberDefault')"
        :description="text('teams.move.memberDefaultHint')"
      >
        <USelect
          :model-value="shownDefault"
          :items="rightItems"
          class="w-full"
          @update:model-value="memberDefault = $event"
        />
      </UFormField>
      <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
      <div role="status" class="flex flex-col gap-1 empty:sr-only">
        <p v-for="effect in effects" :key="effect" class="break-words">{{ effect }}</p>
      </div>
      <p v-if="range === 'everywhere'" class="text-small text-ink-soft">
        {{ text('teams.move.noUndo') }}
      </p>
      <div class="flex flex-wrap gap-2">
        <UButton type="submit" :label="text('teams.move.now')" :disabled="preview === null" />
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
