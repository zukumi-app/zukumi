<script setup lang="ts">
import type { Role } from '@zukumi/model';
import type { AccountRow, Belongings } from '@zukumi/model/service';
import { saveFile } from '~/api/save-file';
import { useChoices } from '~/api/use-choices';
import DialogFrame from '~/look/DialogFrame.vue';
import SavingHint from '~/look/SavingHint.vue';
import { useProblem } from '~/notice/use-problem';
import { useSavingNotice } from '~/notice/use-saving-notice';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import { rememberPerson } from '~/session/same-person';
import { currentMe } from '~/session/session';
import { lockedBecause } from './access';
import AccountDeletion from './AccountDeletion.vue';
import AccountState from './AccountState.vue';
import BoardHandover from './BoardHandover.vue';
import { rolesToGive } from './roles-to-give';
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
  rolesToGive(me.value?.role ?? 'guest', account).map((value) => ({
    value,
    label: text(`role.${value}`),
  })),
);

const isBusy = shallowRef(false);
const { problem, tell } = useProblem(problemText);

async function attempt(action: () => Promise<void>): Promise<void> {
  if (isBusy.value) return;
  isBusy.value = true;
  problem.value = null;
  try {
    await action();
  } catch (error) {
    tell(error);
  } finally {
    isBusy.value = false;
  }
}

const roles = useChoices((_person, role: Role) => accounts.changeRole(account, role), tell);
useSavingNotice(roles, text('common.saving'));

function changeRole(role: Role): void {
  problem.value = null;
  void roles.choose(account.person.id, role);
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
  });
}

async function revokeOtherLinks(): Promise<void> {
  await revokeLinks(account.person.id);
  await loadBoards();
}

const isDownloading = shallowRef(false);

/** Takes long for somebody who has done a lot, and changes nothing at the account. */
async function download(): Promise<void> {
  if (isDownloading.value) return;
  isDownloading.value = true;
  problem.value = null;
  const isSamePerson = rememberPerson();
  try {
    const data = await loadPersonalData(account.person.id);
    // Whoever comes next at this computer must not find it.
    if (isSamePerson()) saveFile(data, 'zukumi-data.json');
  } catch (error) {
    tell(error);
  } finally {
    isDownloading.value = false;
  }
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
        <PersonFigure
          :id="account.person.id"
          :name="account.person.name"
          :color="account.person.color"
          :picture="account.person.picture"
          class="h-12"
        />
        <div class="min-w-0">
          <p class="break-all">{{ account.email ?? text('administration.accounts.noEmail') }}</p>
          <p role="status"><AccountState :account="account" /></p>
        </div>
      </div>

      <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
      <p v-if="lock" class="text-ink-soft">{{ text(`administration.account.${lock}`) }}</p>

      <template v-else>
        <UFormField
          :label="text('administration.account.role')"
          v-bind="
            account.hasProvidedAdmins
              ? { description: text('administration.account.providedAdmins') }
              : {}
          "
        >
          <template #hint>
            <SavingHint :is-saving="roles.waiting(account.person.id) !== undefined" />
          </template>
          <USelect
            :model-value="roles.waiting(account.person.id) ?? account.role"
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
            :aria-disabled="isBusy"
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
            :aria-disabled="isBusy"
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
          :aria-disabled="isDownloading"
          @click="download"
        />
      </section>

      <AccountDeletion
        v-if="lock === null"
        :account="account"
        :belongings="belongings"
        :is-busy="isBusy"
        @order="orderDeletion"
        @take-back="takeDeletionBack"
      />
    </div>
  </DialogFrame>
</template>
