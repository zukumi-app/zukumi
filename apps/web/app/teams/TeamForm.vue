<script setup lang="ts">
import { limits, personColors } from '@zukumi/model';
import {
  moreTeamSigns,
  teamSigns,
  type Team,
  type TeamCreate,
  type TeamIcon,
  type TeamSign,
} from '@zukumi/model/service';
import DialogFrame from '~/look/DialogFrame.vue';
import { useRovingFocus } from '~/look/roving-focus';
import { chooseFiles } from '~/media/choose-files';
import { changeTeam, createTeam, putLogo, removeLogo } from './routes';
import { signGroups } from './sign-groups';
import TeamMark from './TeamMark.vue';
import { keepTeam } from './use-teams';

/** Name, logo, colour and sign of a team, for a new one and for a change. */
const { team = null } = defineProps<{ team?: Team | null }>();
const emit = defineEmits<{ saved: [team: Team]; close: [] }>();

const text = useText();
const problemText = useProblemText();

const look = ref<TeamCreate & { icon: TeamIcon | null }>({
  name: team?.name ?? '',
  color: team?.color ?? 'ocean',
  sign: team?.sign ?? 'leaf',
  icon: team === null ? 'letters' : knownIcon(team.icon),
});
/** A new picture, `null` to go without one, and `undefined` to leave it as it is. */
const logo = shallowRef<{ readonly blob: Blob; readonly address: string } | null | undefined>();
/** Known as soon as the team is saved, so that another attempt does not create a second one. */
const saved = shallowRef(team);
const isBusy = shallowRef(false);
const problem = shallowRef<string | null>(null);
/** Says whether the chosen picture can be used. */
let preparing: Promise<boolean> | null = null;

const letters = 'letters';
const chosenSign = computed(() => look.value.icon ?? look.value.sign);
const hasLogo = computed(() =>
  logo.value === undefined ? team?.logo !== undefined : logo.value !== null,
);
/** The team as it looks now, apart from a picture that has not been sent yet. */
const shown = computed(() => {
  const { icon, ...rest } = look.value;
  return {
    ...rest,
    ...(icon !== null && { icon }),
    ...(logo.value === undefined && team?.logo !== undefined && { id: team.id, logo: team.logo }),
  };
});

const colors = useTemplateRef<HTMLElement>('colors');
const signs = useTemplateRef<HTMLElement>('signs');
const colorKeys = useRovingFocus(colors, 1, '[aria-pressed="true"]');
const signKeys = useRovingFocus(signs, 1, '[aria-pressed="true"]');

/** A newer version may know more. Then the sign below it is what can be chosen here. */
function knownIcon(icon: string | undefined): TeamIcon | null {
  if (icon === letters) return letters;
  return moreTeamSigns.find((candidate) => candidate === icon) ?? null;
}

function lookOf(sign: TeamSign | TeamIcon): Pick<Team, 'sign' | 'icon'> {
  const basic = teamSigns.find((candidate) => candidate === sign);
  return basic === undefined ? { sign: 'leaf', icon: sign } : { sign: basic };
}

function chooseSign(sign: TeamSign | TeamIcon): void {
  const basic = teamSigns.find((candidate) => candidate === sign);
  if (basic !== undefined) look.value = { ...look.value, sign: basic, icon: null };
  else look.value.icon = knownIcon(sign);
}

function setLogo(next: typeof logo.value): void {
  if (logo.value !== null && logo.value !== undefined) URL.revokeObjectURL(logo.value.address);
  logo.value = next;
}

async function prepareLogo(file: File): Promise<boolean> {
  problem.value = null;
  isBusy.value = true;
  const tools = await import('~/media/picture-tools').catch(() => null);
  try {
    if (tools === null) throw new Error('The tools for pictures have not loaded');
    const { blob } = await tools.preparePicture(file, tools.browserCodec);
    setLogo({ blob, address: URL.createObjectURL(blob) });
    return true;
  } catch (error) {
    const code = tools !== null && error instanceof tools.PictureError ? error.code : null;
    problem.value = code === null ? problemText(error) : text(`teams.form.refusedLogo.${code}`);
    return false;
  } finally {
    preparing = null;
    isBusy.value = false;
  }
}

function chooseLogo(): void {
  chooseFiles(false, ([file]) => {
    if (file !== undefined) preparing = prepareLogo(file);
  });
}

async function saveLogo(id: Team['id']): Promise<Team | null> {
  if (logo.value !== null && logo.value !== undefined) return putLogo(id, logo.value.blob);
  return logo.value === null && team?.logo !== undefined ? removeLogo(id) : null;
}

async function save(): Promise<void> {
  if (preparing !== null && !(await preparing)) return;
  const chosen = { ...look.value, name: look.value.name.trim() };
  if (isBusy.value || chosen.name === '') return;
  isBusy.value = true;
  problem.value = null;
  try {
    saved.value = await (saved.value === null
      ? createTeam(chosen)
      : changeTeam(saved.value.id, chosen));
    keepTeam(saved.value);
    const withLogo = await saveLogo(saved.value.id);
    if (withLogo !== null) keepTeam(withLogo);
    emit('saved', withLogo ?? saved.value);
    emit('close');
  } catch (error) {
    problem.value = problemText(error);
  } finally {
    isBusy.value = false;
  }
}

onBeforeUnmount(() => {
  setLogo(undefined);
});
</script>

<template>
  <DialogFrame
    :title="text(team === null ? 'teams.form.create' : 'teams.form.change')"
    @close="emit('close')"
  >
    <form class="flex flex-col gap-4" @submit.prevent="save">
      <div class="flex items-end gap-3">
        <span v-if="logo" class="preview mb-0.5 size-9 shrink-0 rounded-sm" aria-hidden="true">
          <img :src="logo.address" alt="" class="size-full object-cover" />
        </span>
        <TeamMark v-else :team="shown" class="mb-0.5 size-9!" />
        <UFormField :label="text('teams.form.name')" class="flex-1">
          <UInput
            v-model="look.name"
            required
            autofocus
            :maxlength="limits.teamNameCharacters"
            class="w-full"
          />
        </UFormField>
      </div>
      <div role="group" aria-labelledby="team-logo" class="flex flex-col gap-2">
        <span id="team-logo" class="text-label">{{ text('teams.form.logo') }}</span>
        <div class="flex flex-wrap gap-2">
          <UButton
            color="neutral"
            variant="outline"
            :label="text(hasLogo ? 'teams.form.otherLogo' : 'teams.form.addLogo')"
            :disabled="isBusy"
            @click="chooseLogo"
          />
          <UButton
            v-if="hasLogo"
            color="neutral"
            variant="ghost"
            :label="text('teams.form.removeLogo')"
            :disabled="isBusy"
            @click="setLogo(null)"
          />
        </div>
        <p class="text-small text-ink-soft">
          {{ text(hasLogo ? 'teams.form.logoFirst' : 'teams.form.logoHint') }}
        </p>
      </div>
      <fieldset>
        <legend class="mb-2 text-label">{{ text('teams.form.color') }}</legend>
        <div
          ref="colors"
          class="choices"
          @keydown="colorKeys.onKeydown"
          @focusin="colorKeys.onFocusin"
        >
          <button
            v-for="color in personColors"
            :key="color"
            type="button"
            class="choice"
            :aria-label="text(`teams.color.${color}`)"
            :aria-pressed="color === look.color"
            @click="look.color = color"
          >
            <span class="dot" :style="{ backgroundColor: `var(--zk-color-person-${color})` }" />
          </button>
        </div>
      </fieldset>
      <fieldset class="min-w-0">
        <legend class="mb-2 text-label">{{ text('teams.form.sign') }}</legend>
        <!-- Firefox would also stop at an area that scrolls. -->
        <div
          ref="signs"
          tabindex="-1"
          class="signs"
          @keydown="signKeys.onKeydown"
          @focusin="signKeys.onFocusin"
        >
          <button
            type="button"
            class="choice wide"
            :aria-pressed="chosenSign === letters"
            @click="chooseSign(letters)"
          >
            <TeamMark :team="{ name: look.name, color: look.color, sign: 'leaf', icon: letters }" />
            {{ text('teams.form.letters') }}
          </button>
          <div
            v-for="group in signGroups"
            :key="group.name"
            role="group"
            :aria-labelledby="`signs-${group.name}`"
          >
            <p :id="`signs-${group.name}`" class="mb-1 text-small text-ink-soft">
              {{ text(`teams.signGroup.${group.name}`) }}
            </p>
            <div class="choices">
              <button
                v-for="sign in group.signs"
                :key="sign"
                type="button"
                class="choice"
                :title="text(`teams.sign.${sign}`)"
                :aria-label="text(`teams.sign.${sign}`)"
                :aria-pressed="sign === chosenSign"
                @click="chooseSign(sign)"
              >
                <TeamMark :team="{ color: look.color, ...lookOf(sign) }" />
              </button>
            </div>
          </div>
        </div>
      </fieldset>
      <p v-if="problem" role="alert">{{ problem }}</p>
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
.choices {
  display: grid;
  gap: 4px;
  grid-template-columns: repeat(auto-fill, 40px);
}

/* Scrolls by itself, so that the buttons below stay near. */
.signs {
  display: flex;
  overflow-y: auto;
  flex-direction: column;
  gap: var(--zk-spacing-3);
  /* Room for the ring of the focus. */
  margin: -4px;
  max-block-size: 260px;
  padding: 4px;
}

.choice {
  display: grid;
  block-size: 40px;
  border: 2px solid transparent;
  border-radius: var(--zk-rounded-sm);
  inline-size: 40px;
  place-items: center;
}

.choice.wide {
  display: flex;
  flex-shrink: 0;
  align-self: flex-start;
  gap: var(--zk-spacing-2);
  inline-size: auto;
  padding-inline: 6px;
}

.choice:hover {
  background: var(--zk-color-hover);
}

.choice[aria-pressed='true'] {
  border-color: var(--zk-color-ink);
}

.dot {
  block-size: 24px;
  border-radius: var(--zk-rounded-full);
  /* Here the colour is the content. */
  forced-color-adjust: none;
  inline-size: 24px;
}

.preview {
  overflow: hidden;
  background: var(--zk-color-sign-paper);
  outline: 1px solid var(--zk-color-edge);
  outline-offset: -1px;
}

@media (pointer: coarse) {
  .choices {
    grid-template-columns: repeat(auto-fill, 44px);
  }

  .choice {
    block-size: 44px;
    inline-size: 44px;
  }

  .choice.wide {
    inline-size: auto;
  }
}
</style>
