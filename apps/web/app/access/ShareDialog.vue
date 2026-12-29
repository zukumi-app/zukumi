<script setup lang="ts">
import type { Id, Right } from '@zukumi/model';
import type { AccessRequests, LinkRight, PersonRef, Place } from '@zukumi/model/service';
import { loadPersons } from '~/api/routes';
import { answerRequest, loadAccess, loadAccessRequests } from './routes';
import DialogFrame from '~/look/DialogFrame.vue';
import AppIcon from '~/look/AppIcon.vue';
import SavingHint from '~/look/SavingHint.vue';
import { showNotice } from '~/notice/notices';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import { copyWhenReady } from '~/sharing/clipboard';
import { openRight } from '~/sharing/links';
import { useBoardSharing } from '~/sharing/use-board-sharing';
import TeamMark from '~/teams/TeamMark.vue';
import {
  givenRights,
  invitedRights,
  isFixed,
  listedEntries,
  rightsToGive,
  withoutAccess,
  type AccessEntry,
} from './access';
import InviteByEmail from './InviteByEmail.vue';
import RequestAnswer from './RequestAnswer.vue';
import { everyMember, useAccessChanges } from './use-access-changes';

const { board, isReadOnly, isForWorkshop } = defineProps<{
  board: { id: Id; name: string; place: Place };
  /** The administration sees who has access, but changes nothing during a visit. */
  isReadOnly?: boolean;
  /** Something is planned or going on in which everybody should take part. */
  isForWorkshop?: boolean;
}>();
const emit = defineEmits<{ close: [] }>();
const ShareLinks = defineAsyncComponent(() => import('~/sharing/ShareLinks.vue'));
const LinkPeople = defineAsyncComponent(() => import('~/sharing/LinkPeople.vue'));

const { locale } = useI18n();
const text = useText();
const personName = usePersonName();
// Each shows something that the other changes.
const linkState = useBoardSharing(board.id, () => void reload());
const { sharing } = linkState;

const {
  access,
  take,
  reload,
  isSaving,
  problem,
  failure,
  changed,
  final,
  invited,
  inviting,
  save,
  setEntry,
  choose,
  setDefault,
  invite,
  showInvited,
} = useAccessChanges(board.id, () => void linkState.load());
const persons = shallowRef<readonly PersonRef[]>([]);
const requests = shallowRef<AccessRequests['requests']>([]);
const chosen = shallowRef<string | undefined>();
const choice = useTemplateRef<{ triggerRef: HTMLElement | undefined }>('choice');
const list = useTemplateRef<HTMLElement>('list');
const chosenRight = shallowRef<Exclude<Right, 'none'>>('edit');
const owner = computed(() => (board.place.type === 'personal' ? board.place.owner : null));
const team = computed(() => (board.place.type === 'team' ? board.place.team : null));
const entries = computed(() =>
  listedEntries(access.value?.entries ?? [], owner.value?.id, locale.value),
);
/** People without an account. Everybody else stands among the entries. */
const guests = computed(() => {
  if (sharing.value === null) return null;
  const people = sharing.value.people.filter(({ person }) => person.label !== null);
  return { ...sharing.value, people };
});
const candidates = computed(() =>
  withoutAccess(
    persons.value,
    [
      ...(owner.value === null ? [] : [owner.value.id]),
      ...entries.value.map(({ person }) => person.id),
    ],
    locale.value,
  ),
);
const chosenPerson = computed(() => candidates.value.find(({ id }) => id === chosen.value));
const personItems = computed(() =>
  candidates.value.map((person) => ({ value: person.id, label: personName(person) })),
);
const itemsOf = <R extends Right>(rights: readonly R[]) =>
  rights.map((value) => ({ value, label: text(`share.rights.${value}`) }));
const rightItems = computed(() => itemsOf(givenRights));
/** Only what makes a difference for this person. */
const rightItemsFor = (entry: AccessEntry) => itemsOf(rightsToGive(entry));

const invitedRightItems = computed(() => itemsOf(invitedRights));

const summary = computed(() => {
  const count =
    entries.value.filter(({ right }) => right !== 'none').length +
    (guests.value?.people.length ?? 0);
  if (team.value !== null) {
    const right = access.value?.memberDefault ?? 'none';
    return [
      text(`share.team.${right}`, { team: team.value.name }),
      ...(count === 0 ? [] : [text('share.single', { count })]),
    ];
  }
  if (count > 0) return [text('share.others', { count })];
  // Guests are only known with the links.
  return sharing.value === null ? [] : [text('share.onlyYou')];
});
const rightByLink = computed(() => (sharing.value === null ? null : openRight(sharing.value)));

async function load(): Promise<void> {
  problem.value = null;
  try {
    if (isReadOnly) {
      take(await loadAccess(board.id));
      return;
    }
    void linkState.load();
    const [loaded, everybody, asked] = await Promise.all([
      loadAccess(board.id),
      loadPersons(),
      loadAccessRequests(board.id),
    ]);
    [persons.value, requests.value] = [everybody, asked];
    take(loaded);
  } catch (error) {
    problem.value = error;
  }
}

/** Only leads to the board. Whoever has no access gets none through it. */
async function copyAddress(): Promise<void> {
  const address = `${globalThis.location.origin}/boards/${board.id}`;
  const isCopied = await copyWhenReady(Promise.resolve(address));
  showNotice({
    text: isCopied ? text('share.addressCopied') : text('share.addressShown', { address }),
    // To be copied by hand.
    stays: !isCopied,
    topic: 'address',
  });
}

/** The button disappears with the choice, so the focus moves to the next one. */
async function add(): Promise<void> {
  const person = chosenPerson.value;
  if (person === undefined || inviting.value !== null) return;
  const now = await invite(person, chosenRight.value);
  if (now === null) return;
  const isNext = chosen.value === person.id;
  if (isNext) chosen.value = undefined;
  const showing = showInvited(now);
  await nextTick();
  // Somebody else may have been chosen meanwhile.
  if (isNext) (choice.value?.triggerRef ?? list.value)?.focus();
  await showing;
}

function answer(request: Id, right: LinkRight | null): void {
  requests.value = requests.value.filter(({ id }) => id !== request);
  void save(
    request,
    (before) => before,
    () => answerRequest(request, right),
  );
}

function sourceOf({ source, right }: AccessEntry): string {
  return right === 'none' ? text('share.source.banned') : text(`share.source.${source}`);
}

void load();
</script>

<template>
  <DialogFrame :title="text('share.title', { board: board.name })" @close="emit('close')">
    <template v-if="access" #description>
      <template v-for="sentence in summary" :key="sentence">{{ sentence + ' ' }}</template>
      <template v-if="rightByLink">{{ text(`links.anyone.${rightByLink}`) }}</template>
    </template>
    <div class="flex flex-col gap-6">
      <div v-if="problem && !access" role="alert" class="flex flex-col items-start gap-3">
        <p>{{ failure }}</p>
        <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
      </div>
      <p v-else-if="!access" role="status" class="late text-ink-soft">
        {{ text('share.loading') }}
      </p>

      <template v-if="access">
        <ul
          v-if="requests.length > 0"
          :aria-label="text('share.requests')"
          class="flex flex-col gap-2"
        >
          <li
            v-for="request in requests"
            :key="request.id"
            class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-sunken p-3"
          >
            <p class="w-full break-words">
              {{ text('share.requested', { name: personName(request.person) }) }}
            </p>
            <RequestAnswer
              :person="request.person"
              :usual="isForWorkshop ? 'edit' : 'view'"
              @answer="answer(request.id, $event)"
            />
          </li>
        </ul>

        <form v-if="candidates.length > 0" class="flex flex-col gap-3" @submit.prevent="add">
          <div class="flex flex-wrap items-end gap-2">
            <UFormField :label="text('share.add')" class="min-w-48 flex-1">
              <USelectMenu
                ref="choice"
                v-bind="chosen === undefined ? {} : { modelValue: chosen }"
                value-key="value"
                :items="personItems"
                :placeholder="text('share.choose')"
                :search-input="{ placeholder: text('share.search') }"
                class="w-full"
                @update:model-value="chosen = $event"
              >
                <template #empty>{{ text('share.noMatch') }}</template>
              </USelectMenu>
            </UFormField>
            <USelect
              v-if="chosenPerson"
              v-model="chosenRight"
              :items="invitedRightItems"
              :aria-label="text('share.right', { name: personName(chosenPerson) })"
              class="min-w-44 shrink-0"
            />
          </div>
          <template v-if="chosenPerson">
            <p class="text-small text-ink-soft">
              {{ text(`share.preview.${chosenRight}`, { name: personName(chosenPerson) }) }}
            </p>
            <div>
              <UButton
                type="submit"
                :label="text('share.give')"
                :aria-disabled="inviting !== null"
              />
            </div>
          </template>
        </form>
        <p v-else class="text-small text-ink-soft">
          {{ text(isReadOnly ? 'share.readOnly' : 'share.everyone') }}
        </p>
        <InviteByEmail v-if="!isReadOnly" :board="board.id" @invited="showInvited" />
        <p role="status" class="-mt-3 empty:sr-only">
          <span v-if="inviting" class="late">
            {{ text('share.inviting', { name: personName(inviting) }) }}
          </span>
          <template v-else>
            {{
              invited === null
                ? ''
                : invited.right === 'none'
                  ? text('share.stillBanned', { name: personName(invited.person) })
                  : text('share.changed', {
                      name: personName(invited.person),
                      right: text(`share.rights.${invited.right}`),
                    })
            }}
          </template>
        </p>
        <div v-if="invited && invited.right !== 'none'" class="-mt-3 flex flex-col gap-2">
          <p class="text-small text-ink-soft">{{ text('share.tellYourself') }}</p>
          <div>
            <UButton
              color="neutral"
              variant="outline"
              :label="text('share.copyAddress')"
              @click="copyAddress"
            />
          </div>
        </div>
        <hr class="border-line" />

        <ShareLinks
          v-if="sharing"
          :state="linkState"
          :sharing="sharing"
          :is-for-workshop="isForWorkshop"
        />
        <ul
          ref="list"
          tabindex="-1"
          :aria-label="text('share.people')"
          class="flex flex-col gap-1 max-sm:gap-4"
        >
          <li v-if="owner" class="flex min-h-11 items-center gap-3">
            <PersonFigure
              :id="owner.id"
              :color="owner.color"
              :picture="owner.picture"
              class="h-10"
            />
            <span class="min-w-0 flex-1 truncate"
              ><bdi>{{ personName(owner) }}</bdi></span
            >
            <span class="text-small text-ink-soft">{{ text('share.owner') }}</span>
          </li>
          <li v-if="team" class="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
            <TeamMark :team="team" />
            <div class="min-w-14 flex-1">
              <p class="break-words">{{ text('share.members', { team: team.name }) }}</p>
              <SavingHint :is-saving="isSaving(everyMember)" />
            </div>
            <span v-if="isReadOnly" class="text-small text-ink-soft">
              {{ text(`share.rights.${access.memberDefault ?? 'none'}`) }}
            </span>
            <USelect
              v-else
              :model-value="access.memberDefault ?? 'none'"
              :items="rightItems"
              :aria-label="text('share.members', { team: team.name })"
              class="min-w-36 shrink-0 sm:min-w-44"
              @update:model-value="setDefault"
            />
          </li>
          <li
            v-for="entry in entries"
            :key="entry.person.id"
            class="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1"
          >
            <PersonFigure
              :id="entry.person.id"
              :color="entry.person.color"
              :picture="entry.person.picture"
              class="h-10"
            />
            <div class="min-w-14 flex-1 max-sm:min-w-40">
              <p class="break-words">
                <bdi>{{ personName(entry.person) }}</bdi>
              </p>
              <p v-if="!isSaving(entry.person.id)" class="text-small text-ink-soft">
                {{ sourceOf(entry) }}
              </p>
              <SavingHint :is-saving="isSaving(entry.person.id)" />
            </div>
            <span v-if="isReadOnly || isFixed(entry)" class="text-small text-ink-soft">
              {{ text(`share.rights.${entry.right}`) }}
            </span>
            <USelect
              v-else
              :model-value="entry.right"
              :items="rightItemsFor(entry)"
              :aria-label="text('share.right', { name: personName(entry.person) })"
              class="min-w-36 shrink-0 max-sm:ms-10 sm:min-w-44"
              @update:model-value="choose(entry, $event)"
            />
            <button
              v-if="!isReadOnly && !isFixed(entry) && entry.entry !== null"
              type="button"
              class="grid size-9 pointer-coarse:size-11 place-items-center rounded-sm hover:bg-hover"
              :aria-label="text('share.remove', { name: personName(entry.person) })"
              @click="choose(entry, null)"
            >
              <AppIcon name="close" />
            </button>
            <div
              v-if="final?.person === entry.person.id"
              role="alert"
              class="flex w-full flex-col gap-2 rounded-md bg-sunken p-3"
            >
              <p>{{ text('share.final', { name: personName(entry.person) }) }}</p>
              <div class="flex flex-wrap gap-2">
                <UButton
                  color="error"
                  :label="text('share.removeNow')"
                  @click="setEntry(entry.person, final.right)"
                />
                <UButton
                  color="neutral"
                  variant="outline"
                  :label="text('common.cancel')"
                  @click="final = null"
                />
              </div>
            </div>
          </li>
        </ul>

        <LinkPeople v-if="guests" :state="linkState" :sharing="guests" />
      </template>
    </div>
    <!-- Stays in sight, however long the list is. -->
    <template v-if="access" #footer>
      <p v-if="problem" role="alert">{{ failure }}</p>
      <!-- Always there, because screen readers only announce what changes in a place they know. -->
      <div role="status" class="flex flex-wrap items-center gap-2">
        <template v-if="changed && !problem">
          {{
            changed.now === null
              ? text('share.entryRemoved', { name: personName(changed.person) })
              : text('share.changed', {
                  name: personName(changed.person),
                  right: text(`share.rights.${changed.now}`),
                })
          }}
          <UButton
            v-if="changed.canUndo"
            color="neutral"
            variant="ghost"
            :label="text('common.undo')"
            @click="setEntry(changed.person, changed.before)"
          />
        </template>
      </div>
    </template>
  </DialogFrame>
</template>
