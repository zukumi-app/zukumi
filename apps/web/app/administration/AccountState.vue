<script setup lang="ts">
import { accountDeletion, type AccountRow } from '@zukumi/model/service';
import { useMoment } from './use-moment';

const { account } = defineProps<{
  account: Pick<AccountRow, 'state' | 'deletionAt' | 'isBlockedForLong'>;
}>();

const text = useText();
const moment = useMoment();
const state = computed(() => {
  if (account.deletionAt === null) {
    if (account.isBlockedForLong) return text('administration.state.blockedForLong');
    return text(`administration.state.${account.state === 'active' ? 'active' : 'blocked'}`);
  }
  return accountDeletion.isOffered
    ? text('administration.state.deleting', { time: moment(account.deletionAt) })
    : text('administration.state.deletionPaused');
});
</script>

<template>
  <span :class="account.state === 'active' ? 'text-ink-soft' : 'text-danger'">
    {{ state }}
  </span>
</template>
