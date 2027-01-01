<script setup lang="ts">
import { limits } from '@zukumi/model';
import { commentLength, type CommentBody, type PersonRef } from '@zukumi/model/service';
import { isMac } from '~/keyboard/platform';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import {
  askedName,
  bodyOf,
  caretOf,
  changeText,
  insertMention,
  isAtName,
  nameMatcher,
  type AskedName,
  type CommentDraft,
} from './comment-draft';
import type { Mentionable } from './use-mentionable';

/** Where a comment is written. An "@" offers people. */
const { label, action, mentionable, isBusy, startsHere } = defineProps<{
  label: string;
  /** Name of the button that saves. */
  action: string;
  mentionable: Mentionable;
  isBusy: boolean;
  /** Takes the focus as soon as it appears. */
  startsHere: boolean;
}>();
const emit = defineEmits<{ send: [body: CommentBody]; invite: [person: PersonRef] }>();
defineSlots<{ actions?: () => unknown }>();
const draft = defineModel<CommentDraft>('draft', { required: true });
const text = useText();
const personName = usePersonName();
const field = useTemplateRef<HTMLTextAreaElement>('field');
const id = useId();
const { people, outsiders } = mentionable;

const mostOffers = 8;
const asked = shallowRef<AskedName | null>(null);
const active = shallowRef(0);
/** Chosen, but without access to the board. */
const outsider = shallowRef<PersonRef | null>(null);

const offers = computed(() => {
  const query = asked.value?.query;
  if (query === undefined) return [];
  const matches = nameMatcher(query);
  const matching = (persons: readonly PersonRef[], hasAccess: boolean) =>
    persons
      .filter((person) => matches(personName(person)))
      .map((person) => ({ person, name: personName(person), hasAccess }));
  return [...matching(people.value, true), ...matching(outsiders.value, false)].slice(
    0,
    mostOffers,
  );
});
const isOffering = computed(() => offers.value.length > 0 && outsider.value === null);
const body = computed(() => bodyOf(draft.value));
const room = computed(() =>
  body.value === null
    ? limits.commentCharacters
    : limits.commentCharacters - commentLength(body.value),
);
const isSendable = computed(() => body.value !== null && room.value >= 0 && !isBusy);

const caretNow = (): number | null => (field.value === null ? null : caretOf(field.value));

/** Looks for a name before the caret, wherever the person has put it. */
function look(written = draft.value): void {
  asked.value = askedName(written, caretNow());
  active.value = 0;
  outsider.value = null;
}

/** Whoever takes the caret away from the name no longer looks for it. */
function leaveName(): void {
  if (asked.value === null || outsider.value !== null) return;
  if (!isAtName(asked.value, caretNow())) asked.value = null;
}

function onInput({ target }: Event): void {
  if (!(target instanceof HTMLTextAreaElement)) return;
  const { value, selectionStart } = target;
  const changed = changeText(draft.value, value, selectionStart);
  draft.value = changed;
  // The model only follows with the next update.
  look(changed);
}

async function choose({ person, name, hasAccess }: (typeof offers.value)[number]): Promise<void> {
  if (!hasAccess) {
    outsider.value = person;
    return;
  }
  await mention(person, name);
}

async function mention(person: PersonRef, name: string): Promise<void> {
  if (asked.value === null) return;
  const { draft: changed, caret } = insertMention(draft.value, asked.value, {
    id: person.id,
    name,
  });
  draft.value = changed;
  asked.value = null;
  await nextTick();
  field.value?.focus();
  field.value?.setSelectionRange(caret, caret);
}

/** For whoever does not know the sign. */
async function ask(): Promise<void> {
  const element = field.value;
  if (element === null) return;
  const { selectionStart: caret, value } = element;
  const sign = caret === 0 || /[\s(]/.test(value[caret - 1] ?? '') ? '@' : ' @';
  const changed = value.slice(0, caret) + sign + value.slice(element.selectionEnd);
  draft.value = changeText(draft.value, changed, caret + sign.length);
  await nextTick();
  element.focus();
  element.setSelectionRange(caret + sign.length, caret + sign.length);
  look();
}

function send(): void {
  if (body.value !== null && isSendable.value) emit('send', body.value);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  if (event.key === 'Enter' && (isMac ? event.metaKey : event.ctrlKey)) {
    event.preventDefault();
    send();
    return;
  }
  leaveName();
  if (isOffering.value) actOnOffers(event);
}

function actOnOffers(event: KeyboardEvent): void {
  const count = offers.value.length;
  if (event.key === 'ArrowDown') active.value = (active.value + 1) % count;
  else if (event.key === 'ArrowUp') active.value = (active.value - 1 + count) % count;
  else if (event.key === 'Escape') {
    asked.value = null;
    // Only the list closes, not everything around it.
    event.stopPropagation();
  } else if (event.key === 'Enter' || event.key === 'Tab') {
    const offer = offers.value[active.value];
    if (offer !== undefined) void choose(offer);
  } else return;
  event.preventDefault();
}

function leaveOutsider(): void {
  outsider.value = null;
  asked.value = null;
  field.value?.focus();
}

/** Closes only the question, before anything around it hears of the key and takes the text away. */
function onEscape(event: KeyboardEvent): void {
  if (outsider.value === null || event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  leaveOutsider();
}

/** Once they have access they can be mentioned like everybody else. */
watch(people, (known) => {
  const invited = known.find((person) => person.id === outsider.value?.id);
  if (invited === undefined) return;
  outsider.value = null;
  void mention(invited, personName(invited));
});

onMounted(() => {
  if (startsHere) field.value?.focus({ preventScroll: true });
});
</script>

<template>
  <form class="flex flex-col gap-2" @submit.prevent="send" @keydown.esc.capture="onEscape">
    <textarea
      ref="field"
      class="max-h-40 min-h-18 w-full resize-none rounded-sm border border-edge bg-raised px-3 py-2 [field-sizing:content]"
      :value="draft.text"
      :aria-label="label"
      :placeholder="label"
      aria-autocomplete="list"
      :aria-controls="isOffering ? `${id}-people` : undefined"
      :aria-activedescendant="isOffering ? `${id}-${active}` : undefined"
      :aria-describedby="room < 0 ? `${id}-room` : undefined"
      :aria-invalid="room < 0"
      @input="onInput"
      @click="look()"
      @keydown="onKeydown"
      @keyup="leaveName"
    />
    <p v-if="room < 200" :id="`${id}-room`" class="text-small" :class="{ 'text-danger': room < 0 }">
      {{
        room < 0
          ? text('comments.tooLong', { count: -room })
          : text('comments.room', { count: room })
      }}
    </p>
    <ul
      v-if="isOffering"
      :id="`${id}-people`"
      role="listbox"
      :aria-label="text('comments.people')"
      class="max-h-56 overflow-y-auto rounded-md border border-line p-1"
    >
      <li
        v-for="(offer, index) in offers"
        :id="`${id}-${index}`"
        :key="offer.person.id"
        role="option"
        :aria-selected="index === active"
        class="flex min-h-9 cursor-pointer items-center gap-2 rounded-sm px-2 hover:bg-hover aria-selected:bg-active aria-selected:text-on-active pointer-coarse:min-h-11"
        @pointerdown.prevent
        @click="choose(offer)"
      >
        <PersonFigure
          :id="offer.person.id"
          :name="offer.person.name"
          :color="offer.person.color"
          :picture="offer.person.picture"
          class="h-7"
        />
        <span class="min-w-0 flex-1 truncate"
          ><bdi>{{ offer.name }}</bdi></span
        >
        <span v-if="!offer.hasAccess" class="text-small">{{ text('comments.noAccess') }}</span>
      </li>
    </ul>
    <p role="status" class="sr-only">
      {{ isOffering ? text('comments.offers', { count: offers.length }) : '' }}
    </p>
    <div v-if="outsider" role="alert" class="flex flex-col gap-2 rounded-md bg-sunken p-3">
      <p>{{ text('comments.invite', { name: personName(outsider) }) }}</p>
      <div class="flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          :label="text('comments.giveAccess')"
          :disabled="isBusy"
          @click="emit('invite', outsider)"
        />
        <UButton
          color="neutral"
          variant="ghost"
          :label="text('common.cancel')"
          @click="leaveOutsider"
        />
      </div>
    </div>
    <div class="flex items-center gap-2">
      <BarButton :label="text('comments.mention')" @click="ask"
        ><AppIcon name="mention"
      /></BarButton>
      <slot name="actions" />
      <UButton
        type="submit"
        class="ms-auto"
        :label="action"
        :disabled="!isSendable"
        :aria-keyshortcuts="isMac ? 'Meta+Enter' : 'Control+Enter'"
      />
    </div>
  </form>
</template>
