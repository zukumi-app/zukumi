<script setup lang="ts">
import { limits, personColors, teamSigns, type Team, type TeamCreate } from '@zukumi/model';
import DialogFrame from '~/look/DialogFrame.vue';
import { changeTeam, createTeam } from './routes';
import TeamMark from './TeamMark.vue';
import { keepTeam } from './use-teams';

/** Name, colour and sign of a team, for a new one and for a change. */
const { team = null } = defineProps<{ team?: Team | null }>();
const emit = defineEmits<{ saved: [team: Team]; close: [] }>();

const text = useText();
const problemText = useProblemText();

const look = ref<TeamCreate>({
  name: team?.name ?? '',
  color: team?.color ?? 'ocean',
  sign: team?.sign ?? 'leaf',
});
const isBusy = shallowRef(false);
const problem = shallowRef<unknown>(null);

async function save(): Promise<void> {
  const chosen = { ...look.value, name: look.value.name.trim() };
  if (isBusy.value || chosen.name === '') return;
  isBusy.value = true;
  problem.value = null;
  try {
    const saved = await (team === null ? createTeam(chosen) : changeTeam(team.id, chosen));
    keepTeam(saved);
    emit('saved', saved);
    emit('close');
  } catch (error) {
    problem.value = error;
  } finally {
    isBusy.value = false;
  }
}
</script>

<template>
  <DialogFrame
    :title="text(team === null ? 'teams.form.create' : 'teams.form.change')"
    @close="emit('close')"
  >
    <form class="flex flex-col gap-4" @submit.prevent="save">
      <UFormField :label="text('teams.form.name')">
        <UInput
          v-model="look.name"
          required
          autofocus
          :maxlength="limits.teamNameCharacters"
          class="w-full"
        />
      </UFormField>
      <fieldset>
        <legend class="mb-2 text-label">{{ text('teams.form.color') }}</legend>
        <div class="choices">
          <button
            v-for="color in personColors"
            :key="color"
            type="button"
            class="choice"
            :aria-label="text(`teams.color.${color}`)"
            :aria-pressed="color === look.color"
            @click="look.color = color"
          >
            <span class="dot" :style="{ backgroundColor: `var(--sr-color-person-${color})` }" />
          </button>
        </div>
      </fieldset>
      <fieldset>
        <legend class="mb-2 text-label">{{ text('teams.form.sign') }}</legend>
        <div class="choices">
          <button
            v-for="sign in teamSigns"
            :key="sign"
            type="button"
            class="choice"
            :aria-label="text(`teams.sign.${sign}`)"
            :aria-pressed="sign === look.sign"
            @click="look.sign = sign"
          >
            <TeamMark :team="{ color: look.color, sign }" />
          </button>
        </div>
      </fieldset>
      <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
      <div class="flex flex-wrap gap-2">
        <UButton
          type="submit"
          :label="text(team === null ? 'teams.form.create' : 'teams.form.save')"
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

<style scoped>
/* Two full rows of the twelve choices. */
.choices {
  display: grid;
  gap: 4px;
  grid-template-columns: repeat(6, max-content);
}

.choice {
  display: grid;
  block-size: 40px;
  border: 2px solid transparent;
  border-radius: var(--sr-rounded-sm);
  inline-size: 40px;
  place-items: center;
}

.choice:hover {
  background: var(--sr-color-hover);
}

.choice[aria-pressed='true'] {
  border-color: var(--sr-color-ink);
}

.dot {
  block-size: 24px;
  border-radius: var(--sr-rounded-full);
  /* Here the colour is the content. */
  forced-color-adjust: none;
  inline-size: 24px;
}

@media (pointer: coarse) {
  .choice {
    block-size: 44px;
    inline-size: 44px;
  }
}
</style>
