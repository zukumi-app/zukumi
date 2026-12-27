<script setup lang="ts">
import { accessInvitationSchema, type Id, type InvitedPerson, type Right } from '@zukumi/model';
import { failureCode } from '~/api/request';
import { inviteToBoard } from './routes';
import { invitedRights } from './access';
import { useInvitationProblem } from './use-invitation-problem';

/** For people whose name one does not find. Works for accounts only, because nothing is sent. */
const { board } = defineProps<{ board: Id }>();
const emit = defineEmits<{ invited: [invited: InvitedPerson] }>();

const text = useText();
const problemText = useInvitationProblem();
const email = shallowRef('');
const right = shallowRef<Exclude<Right, 'none'>>('edit');
const problem = shallowRef<unknown>(null);
const isInvalid = shallowRef(false);
const isBusy = shallowRef(false);

const rightItems = computed(() =>
  invitedRights.map((value) => ({ value, label: text(`share.rights.${value}`) })),
);
const finding = computed(() => {
  if (isInvalid.value) return text('share.email.invalid');
  if (problem.value === null) return undefined;
  return failureCode(problem.value) === 'unknown_person'
    ? text('share.email.unknown')
    : problemText(problem.value);
});

async function invite(): Promise<void> {
  if (isBusy.value) return;
  problem.value = null;
  const { data } = accessInvitationSchema.safeParse({
    email: email.value.trim(),
    right: right.value,
  });
  isInvalid.value = data === undefined;
  if (data === undefined) return;
  isBusy.value = true;
  try {
    emit('invited', await inviteToBoard(board, data));
    email.value = '';
  } catch (error) {
    problem.value = error;
  } finally {
    isBusy.value = false;
  }
}
</script>

<template>
  <form class="flex flex-col gap-3" novalidate @submit.prevent="invite">
    <UFormField
      :label="text('share.email.label')"
      :help="text('share.email.hint')"
      :error="finding"
    >
      <UInput
        v-model="email"
        type="email"
        inputmode="email"
        autocomplete="off"
        :maxlength="254"
        class="w-full"
      />
    </UFormField>
    <!-- Outside of the field, whose finding is only about the address. -->
    <div v-if="email !== ''" class="flex flex-wrap gap-2">
      <USelect
        v-model="right"
        :items="rightItems"
        :aria-label="text('share.email.right')"
        class="min-w-44"
      />
      <UButton type="submit" :label="text('share.email.invite')" :aria-disabled="isBusy" />
    </div>
  </form>
</template>
