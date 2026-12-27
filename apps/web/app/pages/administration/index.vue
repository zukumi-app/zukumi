<script setup lang="ts">
import type { AccountRow, Id } from '@zukumi/model';
import AccountDialog from '~/administration/AccountDialog.vue';
import AccountEntry from '~/administration/AccountEntry.vue';
import { findAccounts, useAccounts } from '~/administration/use-accounts';

definePageMeta({ areas: ['administration', 'account'] });

const text = useText();
const problemText = useProblemText();
const accounts = useAccounts();
const { list } = accounts;

const search = shallowRef('');
const found = computed(() =>
  list.value.state === 'ready' ? findAccounts(list.value.accounts, search.value) : [],
);

const blockedForLong = computed(() =>
  list.value.state === 'ready'
    ? list.value.accounts.filter(({ isBlockedForLong }) => isBlockedForLong).length
    : 0,
);

const chosen = shallowRef<Id | null>(null);
/** Follows the list, so that the dialog shows every change. */
const opened = computed<AccountRow | undefined>(() =>
  list.value.state === 'ready'
    ? list.value.accounts.find(({ person }) => person.id === chosen.value)
    : undefined,
);

void accounts.load();
</script>

<template>
  <section class="flex flex-col gap-6" aria-labelledby="accounts">
    <h2 id="accounts" class="text-title">{{ text('administration.pages.accounts') }}</h2>

    <p v-if="list.state === 'loading'" role="status" class="late">
      {{ text('administration.accounts.loading') }}
    </p>
    <div v-else-if="list.state === 'failed'" role="alert" class="flex flex-col items-start gap-3">
      <h3 class="text-label">{{ text('administration.accounts.failed') }}</h3>
      <p>{{ problemText(list.error) }}</p>
      <UButton
        color="neutral"
        variant="outline"
        :label="text('common.retry')"
        @click="accounts.load"
      />
    </div>
    <template v-else>
      <p v-if="blockedForLong > 0" class="max-w-prose rounded-sm border border-line p-4">
        {{ text('administration.accounts.blockedForLong', { count: blockedForLong }) }}
      </p>
      <UFormField :label="text('administration.accounts.search')" class="max-w-md">
        <UInput v-model="search" type="search" class="w-full" />
      </UFormField>
      <p role="status" class="text-small text-ink-soft">
        {{
          found.length === 0
            ? text('administration.accounts.noMatch')
            : text('administration.accounts.count', { count: found.length })
        }}
      </p>
      <ul v-if="found.length > 0" aria-labelledby="accounts" class="divide-y divide-line">
        <AccountEntry
          v-for="account in found"
          :key="account.person.id"
          :account="account"
          @open="chosen = account.person.id"
        />
      </ul>
    </template>

    <AccountDialog
      v-if="opened"
      :key="opened.person.id"
      :account="opened"
      :accounts="accounts"
      @close="chosen = null"
    />
  </section>
</template>
