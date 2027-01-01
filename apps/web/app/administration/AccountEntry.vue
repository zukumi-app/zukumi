<script setup lang="ts">
import type { AccountRow } from '@zukumi/model/service';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import AccountState from './AccountState.vue';

/** One account in the list. The whole line opens it. */
const { account } = defineProps<{ account: AccountRow }>();
const emit = defineEmits<{ open: [] }>();

const text = useText();
const personName = usePersonName();
</script>

<template>
  <li class="entry">
    <button
      type="button"
      class="flex min-h-15 w-full items-center gap-3 rounded-sm py-2 text-start hover:bg-hover"
      aria-haspopup="dialog"
      @click="emit('open')"
    >
      <PersonFigure
        :id="account.person.id"
        :name="account.person.name"
        :color="account.person.color"
        :picture="account.person.picture"
        class="h-10"
      />
      <span class="flex min-w-0 flex-1 flex-col gap-x-4 sm:flex-row sm:items-center">
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="break-words text-label"
            ><bdi>{{ personName(account.person) }}</bdi></span
          >
          <span class="text-small break-all text-ink-soft">
            {{ account.email ?? text('administration.accounts.noEmail') }}
          </span>
        </span>
        <span class="text-small sm:w-32">{{ text(`role.${account.role}`) }}</span>
        <AccountState :account="account" class="text-small sm:w-48" />
      </span>
    </button>
  </li>
</template>

<style scoped>
/* Leaves out what is far away. The size keeps the scroll bar steady. */
.entry {
  contain-intrinsic-size: auto 61px;
  content-visibility: auto;
  overflow-clip-margin: 4px;
}
</style>
