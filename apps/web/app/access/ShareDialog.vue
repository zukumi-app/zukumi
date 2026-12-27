<script setup lang="ts">
import type {
  AccessList,
  AccessRequests,
  Id,
  InvitedPerson,
  LinkRight,
  PersonRef,
  Place,
  Right,
} from '@zukumi/model';
import { loadPersons } from '~/api/routes';
import {
  answerRequest,
  changeMemberDefault,
  giveAccess,
  inviteToBoard,
  loadAccess,
  loadAccessRequests,
  removeAccess,
} from './routes';
import DialogFrame from '~/look/DialogFrame.vue';
import AppIcon from '~/look/AppIcon.vue';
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
  isFinal,
  isFixed,
  listedEntries,
  withoutAccess,
  withoutEntry,
  withRight,
  type AccessEntry,
} from './access';
import InviteByEmail from './InviteByEmail.vue';
import RequestAnswer from './RequestAnswer.vue';
import { useInvitationProblem } from './use-invitation-problem';

const ShareLinks = defineAsyncComponent(() => import('~/sharing/ShareLinks.vue'));
const LinkPeople = defineAsyncComponent(() => import('~/sharing/LinkPeople.vue'));

const {
  board,
  isReadOnly = false,
  isForWorkshop = false,
} = defineProps<{
  board: { id: Id; name: string; place: Place };
  /** The administration sees who has access, but changes nothing during a visit. */
  isReadOnly?: boolean;
  /** Something is planned or going on in which everybody should take part. */
  isForWorkshop?: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const { locale } = useI18n();
const text = useText();
const problemText = useProblemText();
const invitationProblem = useInvitationProblem();
const personName = usePersonName();
const linkState = useBoardSharing(board.id);
const { sharing } = linkState;

const access = shallowRef<AccessList | null>(null);
const persons = shallowRef<readonly PersonRef[]>([]);
const requests = shallowRef<AccessRequests['requests']>([]);
const problem = shallowRef<unknown>(null);
/** Only this one is about inviting. The dialog can fail in other ways as well. */
const failedInvitation = shallowRef<unknown>(null);
/** The last change with what applied before, to take it back. */
const changed = shallowRef<{
  person: PersonRef;
  before: Right | null;
  now: Right | null;
  canUndo: boolean;
} | null>(null);
/** Waits for a second click, because nobody could take it back. */
const final = shallowRef<{ person: Id; right: 'none' | null } | null>(null);
const chosen = shallowRef<string | undefined>();
const choice = useTemplateRef<{ triggerRef: HTMLElement | undefined }>('choice');
const list = useTemplateRef<HTMLElement>('list');
const chosenRight = shallowRef<Exclude<Right, 'none'>>('edit');
/** With the right the person has now, which need not be the chosen one. */
const invited = shallowRef<InvitedPerson | null>(null);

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
const rightItems = computed(() =>
  givenRights.map((value) => ({ value, label: text(`share.rights.${value}`) })),
);

const invitedRightItems = computed(() =>
  invitedRights.map((value) => ({ value, label: text(`share.rights.${value}`) })),
);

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
  return [count === 0 ? text('share.onlyYou') : text('share.others', { count })];
});
const rightByLink = computed(() => (sharing.value === null ? null : openRight(sharing.value)));

async function load(): Promise<void> {
  problem.value = null;
  try {
    if (isReadOnly) {
      access.value = await loadAccess(board.id);
      return;
    }
    void linkState.load();
    [access.value, persons.value, requests.value] = await Promise.all([
      loadAccess(board.id),
      loadPersons(),
      loadAccessRequests(board.id),
    ]);
  } catch (error) {
    problem.value = error;
  }
}

/** Shows the change at once and then the state of the server, which knows where a right comes from. */
async function save(
  apply: (list: AccessList) => AccessList,
  request: () => Promise<void>,
): Promise<boolean> {
  const before = access.value;
  if (before === null) return false;
  problem.value = null;
  changed.value = null;
  invited.value = null;
  access.value = apply(before);
  try {
    await request();
    access.value = await loadAccess(board.id);
    return true;
  } catch (error) {
    access.value = before;
    problem.value = error;
    return false;
  }
}

/** `null` takes the entry away, so that what applies without it counts again. */
async function setEntry(person: PersonRef, right: Right | null): Promise<boolean> {
  const former = access.value?.entries.find((entry) => entry.person.id === person.id);
  const canUndo = former === undefined || !isFinal(former, right);
  final.value = null;
  const isSaved = await save(
    (list) => ({
      ...list,
      entries:
        right === null
          ? withoutEntry(list.entries, person.id)
          : withRight(list.entries, person, right),
    }),
    () =>
      right === null ? removeAccess(board.id, person.id) : giveAccess(board.id, person.id, right),
  );
  if (isSaved) changed.value = { person, before: former?.entry ?? null, now: right, canUndo };
  return isSaved;
}

/** Says first what cannot be undone. */
function choose(entry: AccessEntry, right: Right | null): void {
  if (isFinal(entry, right)) {
    final.value = { person: entry.person.id, right: right === null ? null : 'none' };
  } else void setEntry(entry.person, right);
}

function setDefault(memberDefault: Right): void {
  void save(
    (list) => ({ ...list, memberDefault }),
    () => changeMemberDefault(board.id, memberDefault),
  );
}

async function showInvited(now: InvitedPerson): Promise<void> {
  problem.value = null;
  changed.value = null;
  invited.value = now;
  try {
    access.value = await loadAccess(board.id);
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

const failure = computed(() => {
  if (access.value === null) return text('share.failed');
  const explain = problem.value === failedInvitation.value ? invitationProblem : problemText;
  return explain(problem.value);
});

/** The button disappears with the choice, so the focus moves to the next one. */
async function add(): Promise<void> {
  const person = chosenPerson.value;
  if (person === undefined) return;
  problem.value = null;
  changed.value = null;
  invited.value = null;
  try {
    invited.value = await inviteToBoard(board.id, { person: person.id, right: chosenRight.value });
    access.value = await loadAccess(board.id);
    chosen.value = undefined;
    await nextTick();
    (choice.value?.triggerRef ?? list.value)?.focus();
  } catch (error) {
    failedInvitation.value = error;
    problem.value = error;
  }
}

function answer(request: Id, right: LinkRight | null): void {
  requests.value = requests.value.filter(({ id }) => id !== request);
  void save(
    (list) => list,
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
      <template v-for="sentence in summary" :key="sentence">{{ sentence }}{{ ' ' }}</template>
      <template v-if="rightByLink">{{ text(`links.anyone.${rightByLink}`) }}</template>
    </template>
    <div class="flex flex-col gap-6">
      <div v-if="problem && !access" role="alert" class="flex items-center gap-3">
        <p class="flex-1">{{ failure }}</p>
        <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
      </div>
      <p v-else-if="!access" role="status">{{ text('share.loading') }}</p>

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
                v-model="chosen"
                value-key="value"
                :items="personItems"
                :placeholder="text('share.choose')"
                :search-input="{ placeholder: text('share.search') }"
                class="w-full"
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
            <div><UButton type="submit" :label="text('share.give')" /></div>
          </template>
        </form>
        <p v-else class="text-small text-ink-soft">
          {{ text(isReadOnly ? 'share.readOnly' : 'share.everyone') }}
        </p>
        <InviteByEmail v-if="!isReadOnly" :board="board.id" @invited="showInvited" />
        <p role="status" class="-mt-3 empty:hidden">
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
            <PersonFigure :id="owner.id" :color="owner.color" class="h-10" />
            <span class="min-w-0 flex-1 truncate">{{ personName(owner) }}</span>
            <span class="text-small text-ink-soft">{{ text('share.owner') }}</span>
          </li>
          <li v-if="team" class="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
            <TeamMark :team="team" />
            <span class="min-w-14 flex-1 break-words">
              {{ text('share.members', { team: team.name }) }}
            </span>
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
            <PersonFigure :id="entry.person.id" :color="entry.person.color" class="h-10" />
            <div class="min-w-14 flex-1 max-sm:min-w-40">
              <p class="break-words">{{ personName(entry.person) }}</p>
              <p class="text-small text-ink-soft">{{ sourceOf(entry) }}</p>
            </div>
            <span v-if="isReadOnly || isFixed(entry)" class="text-small text-ink-soft">
              {{ text(`share.rights.${entry.right}`) }}
            </span>
            <USelect
              v-else
              :model-value="entry.right"
              :items="rightItems"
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
