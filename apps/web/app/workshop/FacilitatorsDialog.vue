<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { loadAccess } from '~/access/routes';
import { loadPersons } from '~/api/routes';
import DialogFrame from '~/look/DialogFrame.vue';
import LoadProblem from '~/look/LoadProblem.vue';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { loadSharing } from '~/sharing/routes';
import { candidatesFrom, saveFacilitators } from './facilitators';
import { useAttempt } from './use-attempt';
import type { Workshop } from './use-workshop';

/** Decides for this board who may facilitate, and names guests who may do so as well. */
const { board, workshop, present } = defineProps<{
  board: Id;
  workshop: Workshop;
  /** Everybody else on the board. */
  present: readonly PersonRef[];
}>();
const emit = defineEmits<{ close: [] }>();
const { locale } = useI18n();
const text = useText();
const problemText = useProblemText();
const personName = usePersonName();
const { isBusy, attempt } = useAttempt();

const { mode: before, named } = workshop.state.value?.facilitators ?? {
  mode: 'editors',
  named: [],
};
const mode = shallowRef(before);
const chosen = shallowRef<ReadonlySet<Id>>(new Set(named));
const candidates = shallowRef<readonly PersonRef[] | null>(null);
const problem = shallowRef<unknown>(null);

const modes = computed(() => [
  {
    value: 'editors' as const,
    label: text('workshop.facilitators.editors'),
    description: text('workshop.facilitators.editorsHint'),
  },
  { value: 'named' as const, label: text('workshop.facilitators.named') },
]);

async function load(): Promise<void> {
  problem.value = null;
  try {
    const [access, sharing, persons] = await Promise.all([
      loadAccess(board),
      loadSharing(board),
      named.length === 0 ? [] : loadPersons(),
    ]);
    const namedPersons = persons.filter(({ id }) => named.includes(id));
    candidates.value = candidatesFrom(
      access,
      sharing,
      { present, named: namedPersons },
      locale.value,
    );
  } catch (error) {
    problem.value = error;
  }
}
void load();

function choose(id: Id, isChosen: boolean | 'indeterminate'): void {
  const others = [...chosen.value].filter((other) => other !== id);
  chosen.value = new Set(isChosen === true ? [...others, id] : others);
}

async function save(): Promise<void> {
  // Guests who are gone are left out.
  const ids = (candidates.value ?? []).map(({ id }) => id).filter((id) => chosen.value.has(id));
  const isSaved = await attempt(async () => {
    workshop.receive(await saveFacilitators(board, { mode: mode.value, named: ids }));
  });
  if (!isSaved) return;
  showNotice({ text: text('workshop.facilitators.saved') });
  emit('close');
}
</script>

<template>
  <DialogFrame
    :title="text('workshop.facilitators.title')"
    :description="text('workshop.facilitators.hint')"
    @close="emit('close')"
  >
    <LoadProblem v-if="problem" :reason="problemText(problem)" @retry="load" />
    <form v-else-if="candidates" class="flex flex-col gap-4" @submit.prevent="save">
      <URadioGroup v-model="mode" :legend="text('workshop.facilitators.mode')" :items="modes" />
      <fieldset v-if="candidates.length > 0" class="flex flex-col">
        <legend class="mb-1 text-label">{{ text('workshop.facilitators.people') }}</legend>
        <UCheckbox
          v-for="person in candidates"
          :key="person.id"
          class="min-h-10 items-center pointer-coarse:min-h-11"
          :model-value="chosen.has(person.id)"
          :label="personName(person)"
          @update:model-value="choose(person.id, $event)"
        />
      </fieldset>
      <p v-else class="text-small">{{ text('workshop.facilitators.none') }}</p>
      <div>
        <UButton type="submit" :label="text('workshop.facilitators.save')" :disabled="isBusy" />
      </div>
    </form>
    <p v-else role="status" class="late text-ink-soft">{{ text('common.loading') }}</p>
  </DialogFrame>
</template>
