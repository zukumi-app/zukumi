<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { AccessRequests, LinkRight, PersonRef, Place } from '@zukumi/model/service';
import { loadPersons } from '~/api/routes';
import { answerIfOpen } from './answer-request';
import { loadAccess, loadAccessRequests } from './routes';
import DialogFrame from '~/look/DialogFrame.vue';
import SavingHint from '~/look/SavingHint.vue';
import { showNotice } from '~/notice/notices';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import { copyWhenReady } from '~/sharing/clipboard';
import { openRight } from '~/sharing/links';
import { useBoardSharing } from '~/sharing/use-board-sharing';
import TeamMark from '~/teams/TeamMark.vue';
import { givenRights, listedEntries, openRequests, withoutAccess } from './access';
import AccessRow from './AccessRow.vue';
import ChangedAccess from './ChangedAccess.vue';
import InvitePerson from './InvitePerson.vue';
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
  save,
  setEntry,
  choose,
  setDefault,
  startOver,
  showInvited,
} = useAccessChanges(board.id, () => void linkState.load());
const persons = shallowRef<readonly PersonRef[]>([]);
const requests = shallowRef<AccessRequests['requests']>([]);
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
const rightItems = computed(() =>
  givenRights.map((value) => ({ value, label: text(`share.rights.${value}`) })),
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

/** The list is loaded again in any case, so it shows what somebody else has decided meanwhile. */
async function answer(request: Id, right: LinkRight | null): Promise<void> {
  requests.value = requests.value.filter(({ id }) => id !== request);
  const outcome = { isOpen: true };
  const isSaved = await save(
    request,
    (before) => before,
    async () => {
      outcome.isOpen = await answerIfOpen(request, right);
    },
  );
  if (isSaved && !outcome.isOpen) showNotice({ text: text('notifications.settled') });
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
          v-if="openRequests(requests, entries).length > 0"
          :aria-label="text('share.requests')"
          class="flex flex-col gap-2"
        >
          <li
            v-for="request in openRequests(requests, entries)"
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

        <p v-if="isReadOnly" class="text-small text-ink-soft">{{ text('share.readOnly') }}</p>
        <InvitePerson
          v-else
          :board="board.id"
          :candidates="candidates"
          @begin="startOver"
          @invited="showInvited"
        />
        <p role="status" class="-mt-3 empty:sr-only">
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
        <ul :aria-label="text('share.people')" class="flex flex-col gap-1 max-sm:gap-4">
          <li v-if="owner" class="flex min-h-11 items-center gap-3">
            <PersonFigure
              :id="owner.id"
              :name="owner.name"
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
              @update:model-value="setDefault($event, team.id)"
            />
          </li>
          <AccessRow
            v-for="entry in entries"
            :key="entry.person.id"
            :entry="entry"
            :is-read-only="isReadOnly"
            :is-saving="isSaving(entry.person.id)"
            :asks-first="final?.person === entry.person.id"
            @choose="choose(entry, $event)"
            @confirm="final && setEntry(entry.person, final.right)"
            @cancel="final = null"
          />
        </ul>

        <LinkPeople v-if="guests" :state="linkState" :sharing="guests" />
      </template>
    </div>
    <!-- Stays in sight, however long the list is. -->
    <template v-if="access" #footer>
      <p v-if="problem" role="alert">{{ failure }}</p>
      <ChangedAccess
        :changed="problem ? null : changed"
        @undo="setEntry($event.person, $event.before)"
      />
    </template>
  </DialogFrame>
</template>
