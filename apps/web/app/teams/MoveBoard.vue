<script setup lang="ts">
import {
  rightSchema,
  type BoardSummary,
  type Id,
  type PlaceChange,
  type PlacePreview,
  type Project,
  type Right,
} from '@zukumi/model';
import DialogFrame from '~/look/DialogFrame.vue';
import { usePersonName } from '~/people/use-person-name';
import { choiceOf, placeKey } from './place';
import { loadProjects, previewPlace } from './routes';
import { useMoveRange } from './use-move-range';
import { useStanding } from './use-standing';
import { byProjectName, knownTeams } from './use-teams';

/** Takes a board to another place and says before who gains access and who loses it. */
const { board, to = null } = defineProps<{
  board: Pick<BoardSummary, 'id' | 'name' | 'place' | 'right'>;
  /** Where the board has been dropped, chosen from the start. */
  to?: PlaceChange | null;
}>();
const emit = defineEmits<{ move: [place: PlaceChange]; close: [] }>();

const { locale } = useI18n();
const text = useText();
const problemText = useProblemText();
const formats = useFormats();
const personName = usePersonName();

const standingOf = useStanding();
const none = 'none';
const namedPeople = 10;

const now = choiceOf(board.place);
const first = to ?? now;
const place = shallowRef<Id | 'personal'>(first.type === 'team' ? first.team : 'personal');
const project = shallowRef<Id | typeof none>(
  first.type === 'team' ? (first.project ?? none) : none,
);
/** `null` until they are loaded. */
const projects = shallowRef<readonly Project[] | null>(null);
/** Chosen here. Until then the server says what applies. */
const memberDefault = shallowRef<Right | null>(null);
const preview = shallowRef<PlacePreview | null>(null);
/** Stays while the next preview is on its way, so that the field does not come and go. */
const shownDefault = shallowRef<Right | null>(null);
const problem = shallowRef<unknown>(null);

const placeItems = computed(() => [
  { value: 'personal', label: text('place.personal') },
  ...knownTeams.value
    .filter((team) => standingOf(team).mayWork)
    .map(({ id, name }) => ({ value: id, label: name })),
]);
const projectItems = computed(() => [
  { value: none, label: text('teams.move.noProject') },
  ...(projects.value ?? [])
    .toSorted(byProjectName(locale.value))
    .map(({ id, name }) => ({ value: id, label: name })),
]);
const staysInTeam = computed(() => now.type === 'team' && place.value === now.team);
const choice = computed<PlaceChange>(() =>
  place.value === 'personal'
    ? { type: 'personal' }
    : {
        type: 'team',
        team: place.value,
        project: project.value === none ? null : project.value,
        ...(memberDefault.value !== null && { memberDefault: memberDefault.value }),
      },
);
const rightItems = computed(() =>
  rightSchema.options.map((value) => ({ value, label: text(`share.rights.${value}`) })),
);
const range = useMoveRange()(board);
const isElsewhere = computed(() => placeKey(choice.value) !== placeKey(now));

const effects = computed(() => {
  if (preview.value === null) return [];
  const { gain, gainCount, lose, loseCount } = preview.value;
  if (gainCount + loseCount === 0) return [text('teams.move.same')];
  return [
    ...(gainCount > 0
      ? [text('teams.move.gain', { count: gainCount, names: namesOf(gain, gainCount) })]
      : []),
    ...(loseCount > 0
      ? [text('teams.move.lose', { count: loseCount, names: namesOf(lose, loseCount) })]
      : []),
  ];
});

function namesOf(people: PlacePreview['gain'], count: number): string {
  const names = people.slice(0, namedPeople).map(personName);
  const more = count - names.length;
  if (more > 0) names.push(text('teams.move.more', { count: more }));
  return new Intl.ListFormat(formats.value).format(names);
}

function choosePlace(chosen: string): void {
  place.value = chosen;
  project.value = none;
  memberDefault.value = null;
  shownDefault.value = null;
}

watch(
  place,
  async (team) => {
    projects.value = null;
    if (team === 'personal') return;
    try {
      const loaded = await loadProjects(team);
      if (place.value === team) projects.value = loaded;
    } catch (error) {
      problem.value = error;
    }
  },
  { immediate: true },
);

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
      <UFormField v-if="projects && projects.length > 0" :label="text('teams.move.project')">
        <USelect v-model="project" :items="projectItems" class="w-full" />
      </UFormField>
      <p v-else-if="projects && range === 'projects'">{{ text('teams.move.noProjects') }}</p>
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
      <div role="status" class="flex flex-col gap-1 empty:hidden">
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
