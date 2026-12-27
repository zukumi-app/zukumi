<script setup lang="ts">
import { accountDeletion, type AccountRow, type Belongings, type Role } from '@zukumi/model';
import { saveFile } from '~/api/save-file';
import DialogFrame from '~/look/DialogFrame.vue';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import { currentMe } from '~/session/session';
import { lockedBecause, rolesToGive } from './access';
import AccountDeletion from './AccountDeletion.vue';
import AccountState from './AccountState.vue';
import BoardHandover from './BoardHandover.vue';
import { loadBelongings, loadPersonalData, revokeLinks } from './routes';
import type { AccountsState } from './use-accounts';
import { useAdministrationProblem } from './use-administration-problem';

/** Everything the administration can do with one account. */
const { account, accounts } = defineProps<{ account: AccountRow; accounts: AccountsState }>();
const emit = defineEmits<{ close: [] }>();

const text = useText();
const personName = usePersonName();
const problemText = useAdministrationProblem();

const me = computed(() => currentMe.value);
const lock = computed(() =>
  me.value === null
    ? 'owner'
    : lockedBecause({ id: me.value.person.id, role: me.value.role }, account),
);
const roleItems = computed(() =>
  rolesToGive(me.value?.role ?? 'guest').map((value) => ({ value, label: text(`role.${value}`) })),
);

const blockButton = useTemplateRef<{ $el: HTMLElement }>('block');
const isBusy = shallowRef(false);
const problem = shallowRef<unknown>(null);

async function attempt(action: () => Promise<void>): Promise<void> {
  if (isBusy.value) return;
  isBusy.value = true;
  problem.value = null;
  try {
    await action();
  } catch (error) {
    problem.value = error;
  } finally {
    isBusy.value = false;
  }
}

function changeRole(role: Role): void {
  void attempt(() => accounts.changeRole(account, role));
}

function toggleBlock(): void {
  void attempt(async () => {
    if (account.state !== 'active') return accounts.unblock(account);
    const isRevoking = takesLinks.value;
    await accounts.block(account);
    // The server revokes links only once the account is blocked.
    if (isRevoking) await revokeOtherLinks();
  });
}

function orderDeletion(boardsUsedByOthers: number): void {
  void attempt(async () => {
    try {
      await accounts.orderDeletion(account, boardsUsedByOthers);
    } catch (error) {
      // Shows what others use by now, so that the person can decide again.
      await loadBoards();
      throw error;
    }
  });
}

function takeDeletionBack(): void {
  void attempt(async () => {
    await accounts.cancelDeletion(account);
    if (accountDeletion.isOffered) return;
    // The button that had the focus is gone with its whole section.
    await nextTick();
    blockButton.value?.$el.focus();
  });
}

async function revokeOtherLinks(): Promise<void> {
  await revokeLinks(account.person.id);
  await loadBoards();
}

function download(): void {
  void attempt(async () => {
    saveFile(await loadPersonalData(account.person.id), 'zukumi-data.json');
  });
}

const belongings = shallowRef<Belongings | null>(null);
const haveBoardsFailed = shallowRef(false);
/** Links on boards of others that stay valid without the person. */
const otherLinks = computed(() => belongings.value?.linksOnOtherBoards ?? 0);
const takesLinks = shallowRef(false);

async function loadBoards(): Promise<void> {
  haveBoardsFailed.value = false;
  try {
    belongings.value = await loadBelongings(account.person.id);
  } catch {
    // Shown at the section, because the rest of the dialog works without it.
    haveBoardsFailed.value = true;
  }
}

void loadBoards();
</script>

<template>
  <DialogFrame :title="personName(account.person)" @close="emit('close')">
    <div class="flex flex-col gap-6">
      <div class="flex items-center gap-3">
        <PersonFigure :id="account.person.id" :color="account.person.color" class="h-12" />
        <div class="min-w-0">
          <p class="break-all">{{ account.email ?? text('administration.accounts.noEmail') }}</p>
          <p role="status"><AccountState :account="account" /></p>
        </div>
      </div>

      <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
      <p v-if="lock" class="text-ink-soft">{{ text(`administration.account.${lock}`) }}</p>

      <template v-else>
        <UFormField :label="text('administration.account.role')">
          <USelect
            :model-value="account.role"
            :items="roleItems"
            class="w-full"
            @update:model-value="changeRole"
          />
        </UFormField>

        <section v-if="account.state !== 'deleting'" class="flex flex-col items-start gap-2">
          <h3 class="text-label">{{ text('administration.account.access') }}</h3>
          <p :id="`${account.person.id}-access`" class="text-small text-ink-soft">
            {{
              text(
                account.state === 'active'
                  ? 'administration.account.blockHint'
                  : 'administration.account.unblockHint',
              )
            }}
          </p>
          <USwitch
            v-if="account.state === 'active' && otherLinks > 0"
            v-model="takesLinks"
            :label="text('administration.links.also', { count: otherLinks })"
            :description="text('administration.links.hint')"
            class="my-2 w-full"
          />
          <UButton
            ref="block"
            color="neutral"
            variant="outline"
            :label="
              text(
                account.state === 'active'
                  ? 'administration.account.block'
                  : 'administration.account.unblock',
              )
            "
            :aria-describedby="`${account.person.id}-access`"
            @click="toggleBlock"
          />
        </section>

        <section
          v-if="account.state !== 'active' && otherLinks > 0"
          class="flex flex-col items-start gap-2"
        >
          <h3 class="text-label">{{ text('administration.links.title') }}</h3>
          <p :id="`${account.person.id}-links`" class="text-small text-ink-soft">
            {{ text('administration.links.left', { count: otherLinks }) }}
            {{ text('administration.links.hint') }}
          </p>
          <UButton
            color="neutral"
            variant="outline"
            :label="text('administration.links.revoke')"
            :aria-describedby="`${account.person.id}-links`"
            @click="attempt(revokeOtherLinks)"
          />
        </section>

        <BoardHandover
          :account="account"
          :belongings="belongings"
          :has-failed="haveBoardsFailed"
          @load="loadBoards"
        />
      </template>

      <section v-if="lock !== 'own'" class="flex flex-col items-start gap-2">
        <h3 class="text-label">{{ text('administration.account.data') }}</h3>
        <p :id="`${account.person.id}-data`" class="text-small text-ink-soft">
          {{ text('administration.account.dataHint') }}
        </p>
        <UButton
          color="neutral"
          variant="outline"
          :label="text('administration.account.download')"
          :aria-describedby="`${account.person.id}-data`"
          @click="download"
        />
      </section>

      <AccountDeletion
        v-if="lock === null && (accountDeletion.isOffered || account.deletionAt !== null)"
        :account="account"
        :belongings="belongings"
        :is-busy="isBusy"
        @order="orderDeletion"
        @take-back="takeDeletionBack"
      />
    </div>
  </DialogFrame>
</template>
