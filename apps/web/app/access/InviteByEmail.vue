<script setup lang="ts">
import type { Id, Right } from '@zukumi/model';
import { accessInvitationSchema, type InvitedPerson } from '@zukumi/model/service';
import { failureCode } from '~/api/request';
import { useProblem } from '~/notice/use-problem';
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
const explain = (error: unknown): string =>
  failureCode(error) === 'unknown_person' ? text('share.email.unknown') : problemText(error);
const { problem, tell } = useProblem(explain);
const isInvalid = shallowRef(false);
const isBusy = shallowRef(false);

const rightItems = computed(() =>
  invitedRights.map((value) => ({ value, label: text(`share.rights.${value}`) })),
);
const finding = computed(() => {
  if (isInvalid.value) return text('share.email.invalid');
  return problem.value === null ? undefined : explain(problem.value);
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
    tell(error);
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
      v-bind="finding === undefined ? {} : { error: finding }"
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
    <p role="status" class="empty:sr-only">
      <span v-if="isBusy" class="late">{{ text('share.email.inviting') }}</span>
    </p>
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
