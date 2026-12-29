<script setup lang="ts">
import type { AccountRow } from '@zukumi/model/service';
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
  return text('administration.state.deleting', { time: moment(account.deletionAt) });
});
</script>

<template>
  <span :class="account.state === 'active' ? 'text-ink-soft' : 'text-danger'">
    {{ state }}
  </span>
</template>
