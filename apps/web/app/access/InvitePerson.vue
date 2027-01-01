<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { InvitedPerson, PersonRef } from '@zukumi/model/service';
import { failureCode } from '~/api/request';
import { showNotice } from '~/notice/notices';
import { useProblem } from '~/notice/use-problem';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import { rememberPerson } from '~/session/same-person';
import { currentMe } from '~/session/session';
import { invitedRights, isAddress } from './access';
import { inviteToBoard } from './routes';
import { useInvitationProblem } from './use-invitation-problem';
import { useInviting } from './use-inviting';
import { useSuggestions } from './use-suggestions';

/** Gives somebody access by name, or by address if one does not find the name. */
const { board, candidates } = defineProps<{ board: Id; candidates: readonly PersonRef[] }>();
const emit = defineEmits<{ begin: []; invited: [invited: InvitedPerson] }>();

const text = useText();
const personName = usePersonName();
const invitationProblem = useInvitationProblem();
const id = useId();
const field = useTemplateRef<{ inputRef: HTMLElement | null }>('field');
const root = useTemplateRef<HTMLElement>('root');
const isInvalid = shallowRef(false);
const isSamePerson = rememberPerson();

const explain = (error: unknown): string =>
  failureCode(error) === 'unknown_person' ? text('share.email.unknown') : invitationProblem(error);
const { problem, tell } = useProblem(explain);

const inviting = useInviting({
  candidates: () => candidates,
  nameOf: personName,
  send: (invitation) => inviteToBoard(board, invitation),
  onInvited: (now) => {
    emit('invited', now);
  },
  onRefused: (error, name) => {
    if (typed.value === name) tell(error);
    else if (isSamePerson()) {
      showNotice({ text: text('share.refused', { name, reason: explain(error) }) });
    }
  },
});
const { typed, right, matching, person, rightToCome, sent } = inviting;
const { isShown, active, open, close, onKeydown } = useSuggestions(
  root,
  () => field.value?.inputRef ?? null,
  () => matching.value,
  pick,
);
const rightItems = computed(() =>
  invitedRights.map((value) => ({ value, label: text(`share.rights.${value}`) })),
);
const finding = computed(() => {
  if (isInvalid.value) return text('share.email.invalid');
  return problem.value === null ? null : explain(problem.value);
});
const whatFollows = computed(() =>
  text(currentMe.value?.sendsMail === true ? 'share.email.hintWithMail' : 'share.email.hint'),
);
const hint = computed(() => {
  if (person.value !== undefined) {
    return text(`share.preview.${rightToCome.value}`, { name: personName(person.value) });
  }
  if (isAddress(typed.value)) return whatFollows.value;
  if (candidates.length === 0) return text('share.everyone');
  return matching.value.length === 0 ? text('share.noMatch') : whatFollows.value;
});

function forgetFinding(): void {
  isInvalid.value = false;
  problem.value = null;
}

function pick(chosen: PersonRef): void {
  forgetFinding();
  inviting.pick(chosen);
  close();
}

function onType(value: string): void {
  forgetFinding();
  inviting.type(value);
  open(value.trim() !== '' && !isAddress(value));
}

/** Somebody who has moved on meanwhile stays where they are. */
function returnToField(): void {
  const { activeElement } = document;
  if (activeElement === document.body || root.value?.contains(activeElement) === true) {
    field.value?.inputRef?.focus();
  }
}

async function invite(): Promise<void> {
  if (sent.value !== null) return;
  forgetFinding();
  const invitation = inviting.wanted();
  isInvalid.value = invitation === null;
  if (invitation === null) return;
  close();
  emit('begin');
  if (await inviting.invite(invitation)) returnToField();
}
</script>

<template>
  <form ref="root" class="flex flex-col gap-2" novalidate @submit.prevent="invite">
    <label :for="id" class="text-label">{{ text('share.add') }}</label>
    <div class="flex flex-wrap gap-2">
      <UInput
        :id="id"
        ref="field"
        :model-value="typed"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="isShown"
        :aria-controls="`${id}-list`"
        :aria-activedescendant="active && `${id}-${active.id}`"
        :aria-describedby="`${id}-hint`"
        :aria-invalid="finding !== null"
        autocomplete="off"
        :placeholder="text('share.choose')"
        v-bind="finding === null ? {} : { color: 'error', highlight: true }"
        class="min-w-48 flex-1 max-sm:basis-full"
        @update:model-value="onType"
        @keydown="onKeydown"
      />
      <USelect
        v-model="right"
        :items="rightItems"
        :aria-label="text('share.email.right')"
        class="min-w-36 max-sm:flex-1"
      />
      <UButton type="submit" :label="text('share.give')" :aria-disabled="sent !== null" />
    </div>
    <ul
      v-show="isShown"
      :id="`${id}-list`"
      role="listbox"
      :aria-label="text('share.choose')"
      class="max-h-56 overflow-y-auto rounded-md border border-line p-1"
    >
      <li
        v-for="each in matching"
        :id="`${id}-${each.id}`"
        :key="each.id"
        role="option"
        :aria-selected="active?.id === each.id"
        class="flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2 hover:bg-hover aria-selected:bg-hover"
        @click="pick(each)"
      >
        <PersonFigure
          :id="each.id"
          :name="each.name"
          :color="each.color"
          :picture="each.picture"
          class="h-7"
        />
        <bdi class="min-w-0 flex-1 break-words">{{ personName(each) }}</bdi>
      </li>
    </ul>
    <p :id="`${id}-hint`" role="status" class="text-small text-ink-soft">
      <span v-if="finding" class="text-danger">{{ finding }}</span>
      <template v-else>{{ hint }}</template>
    </p>
    <p role="status" class="empty:sr-only">
      <span v-if="sent" class="late">{{ text('share.inviting', { name: sent }) }}</span>
    </p>
  </form>
</template>
