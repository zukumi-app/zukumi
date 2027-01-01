<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { BoardObject, DocumentView, Id } from '@zukumi/model';
import type { BoardAction, CommandContext } from '~/commands/command';
import AppIcon from '~/look/AppIcon.vue';
import SidePanel from '~/look/SidePanel.vue';
import type { Refusals } from '~/votes/own-votes';
import type { TextCommand } from '~/writing/text-commands';
import type { WritingHost } from '~/writing/writing-desk';
import { peopleIn, titleOf } from './about';
import { outlineOf, stopAfter, stopFor, stopsOf } from './outline';
import OutlineActions from './OutlineActions.vue';
import OutlineField from './OutlineField.vue';
import OutlineItem from './OutlineItem.vue';
import { fieldsOf } from './words';

/** The whole board as a list: frames as sections, and in them what they hold. */
const {
  view,
  language,
  order,
  selected,
  context,
  written,
  authorOf,
  personName,
  isFixed,
  counts,
  canGetVotes,
  refusals,
  votesLeft,
} = defineProps<{
  view: DocumentView;
  /** The language of the board, which its texts are written in. */
  language: string;
  /** What can be seen on the board, in reading order. */
  order: readonly Id[];
  selected: readonly Id[];
  context: CommandContext;
  /** The object the person is writing in, here or on the board. */
  written: Id | null;
  /** `null` unless everybody may see who has written the note. */
  authorOf: (object: BoardObject) => string | null;
  /** `null` while nobody may see who takes part, or the name is not known. */
  personName: (account: Id) => string | null;
  /** Whether nobody or only somebody else may change the object. */
  isFixed: (object: BoardObject) => boolean;
  /** Votes people may see. */
  counts: ReadonlyMap<Id, number>;
  canGetVotes: (object: Id) => boolean;
  refusals: (object: Id) => Refusals;
  /** `null` unless the person takes part in an open vote. */
  votesLeft: number | null;
}>();
const emit = defineEmits<{
  select: [objects: Id[]];
  act: [action: BoardAction];
  vote: [object: Id, change: 1 | -1];
  write: [object: BoardObject, field: string, host: WritingHost];
  stopWriting: [];
  run: [command: TextCommand];
  /** The field has moved and needs the focus again. */
  refocus: [];
  add: [kind: NewKind, frame: Id | null];
  close: [];
}>();
const text = useText();

const newKinds = ['note', 'text', 'shape', 'frame'] as const;
type NewKind = (typeof newKinds)[number];

const panel = useTemplateRef<{ focusTitle: () => void }>('panel');
const root = useTemplateRef<HTMLElement>('root');
const hint = useId();
const sections = computed(() => outlineOf(order, view));
const stops = computed(() => stopsOf(sections.value));
const chosen = computed(() => new Set(selected));
/** The actions stand below the object that was selected last. */
const active = computed(() => selected.at(-1) ?? null);
const current = shallowRef<Id | null>(active.value ?? stops.value[0] ?? null);
const editing = shallowRef<Id | null>(null);
/** While the person is asked where the marked text leads. */
const link = shallowRef<{ readonly href: string | null } | null>(null);
/** Holds the field for writing, wherever the entry stands. */
const host = document.createElement('div');
/** Whether the person has finished writing, instead of being interrupted. */
let hasFinished = false;

const activeFrame = computed(() => {
  const id = active.value;
  return (
    sections.value.find(
      ({ frame, entries }) => frame?.id === id || entries.some(({ object }) => object.id === id),
    )?.frame ?? null
  );
});
const addItems = computed<DropdownMenuItem[]>(() =>
  newKinds.map((kind) => ({
    label: text(`commands.${kind}`),
    onSelect: () => {
      emit('add', kind, activeFrame.value?.id ?? null);
    },
  })),
);

const nameOf = (object: BoardObject): string => titleOf(object, text);

/** What the actions are about. */
function actionsLabel(object: BoardObject): string {
  if (selected.length > 1) return text('selection.count', { count: selected.length });
  const [kind, name] = [text(`kind.${object.kind}`), nameOf(object)];
  return text('outline.actions', {
    object: name === kind ? kind : text('move.object', { kind, text: name }),
  });
}

function endsOf(object: BoardObject): string | null {
  if (object.kind !== 'connector') return null;
  const [from, to] = [object.props.start, object.props.end].map(({ object: id }) => {
    const end = id === null ? undefined : view.get(id);
    return end === undefined ? text('outline.loose') : nameOf(end);
  });
  return text('outline.leads', { from: from ?? '', to: to ?? '' });
}

function personOf(object: BoardObject): string | null {
  const names = peopleIn(object).flatMap((account) => personName(account) ?? []);
  return names.length === 0 ? null : names.join(', ');
}

function votesOf(id: Id): string | null {
  const count = counts.get(id);
  if (count === undefined) return null;
  return text(votesLeft === null ? 'vote.count' : 'vote.here', { count });
}

const mayWriteIn = (object: BoardObject): boolean =>
  context.mayEdit && !isFixed(object) && fieldsOf(object).length > 0;

// Focus

function elementOf(id: Id | null): HTMLElement | null {
  return id === null
    ? null
    : (root.value?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"]`) ?? null);
}

function focusStop(): void {
  const element = elementOf(current.value);
  if (element === null) panel.value?.focusTitle();
  else element.focus();
}

watch(stops, (now, before) => {
  current.value = stopAfter(current.value, before, now);
  if (editing.value !== null && !now.includes(editing.value)) emit('stopWriting');
});

/** An entry loses the focus when it is deleted, and also when it only gets another place. */
let focused: HTMLElement | null = null;
onBeforeUpdate(() => {
  const { activeElement } = document;
  const isInside = root.value?.contains(activeElement) === true;
  focused = isInside && activeElement instanceof HTMLElement ? activeElement : null;
});
onUpdated(() => {
  const isLost = document.activeElement === null || document.activeElement === document.body;
  if (focused === null || !isLost) return;
  if (host.contains(focused)) {
    if (host.isConnected) emit('refocus');
    // The entry in the other section takes the field in right after this.
    else
      void nextTick(() => {
        emit('refocus');
      });
  } else if (focused.isConnected) focused.focus({ preventScroll: true });
  else focusStop();
});
onMounted(focusStop);

/** The board and the list always show the same selection, but only one of them has the focus. */
watch(
  active,
  (id) => {
    if (id === null || root.value?.contains(document.activeElement) === true) return;
    current.value = id;
    elementOf(id)?.scrollIntoView({ block: 'nearest' });
  },
  { flush: 'post' },
);

function onFocusin({ target }: FocusEvent): void {
  const id = target instanceof HTMLElement ? target.dataset['entry'] : undefined;
  if (id !== undefined) current.value = id;
}

// Selecting and acting

/** Pressing an entry again takes it out of the selection. */
function choose(id: Id, adds: boolean): void {
  if (chosen.value.has(id)) {
    emit(
      'select',
      selected.filter((each) => each !== id),
    );
  } else emit('select', adds ? [...selected, id] : [id]);
}

/** The second click of a double click opens the text and must not undo the first. */
function click(event: MouseEvent, id: Id): void {
  if (event.detail < 2) choose(id, isAdding(event));
}

const isAdding = ({ shiftKey, ctrlKey, metaKey }: MouseEvent | KeyboardEvent): boolean =>
  shiftKey || ctrlKey || metaKey;

async function writeIn(id: Id): Promise<void> {
  const object = view.get(id);
  if (object === undefined || !mayWriteIn(object)) return;
  if (!chosen.value.has(id) || selected.length > 1) emit('select', [id]);
  const [field] = fieldsOf(object);
  if (field === undefined) return;
  current.value = id;
  editing.value = id;
  hasFinished = false;
  await nextTick();
  emit('write', object, field, {
    element: host,
    left: () => {
      hasFinished = true;
    },
    next: () => {
      hasFinished = true;
      const { parent } = view.get(id)?.props ?? object.props;
      if (object.kind === 'note') emit('add', 'note', parent);
    },
    linkAsked: (href) => {
      link.value = { href };
    },
  });
}

function onKeydown(event: KeyboardEvent): void {
  const { key } = event;
  const id = entryOf(event.target);
  if (id === undefined || event.altKey) return;
  const next = isAdding(event) ? null : stopFor(key, id, stops.value);
  if (next !== null) elementOf(next)?.focus();
  else if (key === ' ' || key === 'Enter') choose(id, isAdding(event));
  else if (hasCommandKey(event) || !change(id, event)) return;
  event.preventDefault();
}

function hasCommandKey({ ctrlKey, metaKey }: KeyboardEvent): boolean {
  return ctrlKey || metaKey;
}

function entryOf(target: EventTarget | null): Id | undefined {
  return target instanceof HTMLElement ? target.dataset['entry'] : undefined;
}

/** Answers whether the key means something for an entry. */
function change(id: Id, { key, repeat }: KeyboardEvent): boolean {
  const isVote = key === '+' || key === '-';
  const isRemoval = key === 'Delete' || key === 'Backspace';
  if (isVote && canGetVotes(id)) emit('vote', id, key === '+' ? 1 : -1);
  else if (key === 'F2') void writeIn(id);
  else if (isRemoval && context.mayEdit) {
    // The focus goes on to the next entry, which a key held down would delete as well.
    if (!repeat) remove(id);
  } else return false;
  return true;
}

function remove(id: Id): void {
  if (!chosen.value.has(id)) emit('select', [id]);
  emit('act', { type: 'delete' });
}

/** Some browsers press a button only when the space bar is let go, also if the key was dealt with. */
function onKeyup(event: KeyboardEvent): void {
  const isEntry =
    event.target instanceof HTMLElement && event.target.dataset['entry'] !== undefined;
  if (isEntry && event.key === ' ') event.preventDefault();
}

// Writing

/** The text has the focus again before the form goes, so that writing does not end. */
function closeLink(): void {
  emit('refocus');
  link.value = null;
}

function runInField(command: TextCommand): void {
  emit('run', command);
  closeLink();
}

watch(editing, () => {
  link.value = null;
});

function leaveField(): void {
  if (editing.value === null) return;
  editing.value = null;
  emit('stopWriting');
}

watch(
  () => written,
  async (id) => {
    if (editing.value === null || id !== null) return;
    editing.value = null;
    // It may go on at once in a new note.
    await nextTick();
    if (toValue(editing) !== null) return;
    // Whoever is interrupted goes on typing, and on an entry the next key could delete an object.
    if (hasFinished) focusStop();
    else panel.value?.focusTitle();
  },
);

onBeforeUnmount(leaveField);

defineExpose({
  focus: focusStop,
  /** Opens the field of an object that has just been added. */
  async write(id: Id): Promise<void> {
    await nextTick();
    await writeIn(id);
  },
});
</script>

<template>
  <SidePanel
    ref="panel"
    :title="text('outline.title')"
    :aria-describedby="hint"
    @close="emit('close')"
  >
    <template #top>
      <p :id="hint" class="sr-only">{{ text('outline.hint') }}</p>
      <div v-if="context.mayEdit" class="px-4 pb-3">
        <UDropdownMenu :items="addItems">
          <UButton color="neutral" variant="outline" class="max-w-full">
            <AppIcon name="add" />
            <span class="truncate">{{
              activeFrame
                ? text('outline.addTo', { frame: nameOf(activeFrame) })
                : text('outline.add')
            }}</span>
          </UButton>
        </UDropdownMenu>
      </div>
    </template>
    <div
      ref="root"
      class="flex flex-col gap-4"
      @keydown="onKeydown"
      @keyup="onKeyup"
      @focusin="onFocusin"
    >
      <p v-if="sections.length === 0" class="px-2 py-4 text-ink-soft">
        {{ text('outline.empty') }}
      </p>
      <!-- Without names of their own, because every one would become a landmark. -->
      <section v-for="{ frame, depth, entries } in sections" :key="frame?.id ?? 'outside'">
        <template v-if="frame">
          <component :is="`h${Math.min(depth + 2, 6)}`" class="text-label">
            <OutlineItem
              :object="frame"
              :language="language"
              :votes="votesOf(frame.id)"
              :is-selected="chosen.has(frame.id)"
              :is-stop="frame.id === current"
              :is-written="frame.id === editing"
              @click="click($event, frame.id)"
              @dblclick="writeIn(frame.id)"
            />
          </component>
          <OutlineField
            v-if="frame.id === editing"
            :host="host"
            :link="link"
            @leave="leaveField"
            @run="runInField"
            @back="closeLink"
          />
          <OutlineActions
            v-else-if="frame.id === active"
            :label="actionsLabel(frame)"
            :context="context"
            :is-single="selected.length === 1"
            :may-write="selected.length === 1 && mayWriteIn(frame)"
            :votes="null"
            :refusals="refusals(frame.id)"
            @write="writeIn(frame.id)"
            @act="emit('act', $event)"
          />
        </template>
        <h3 v-else-if="sections.length > 1" class="px-2 pb-1 text-label">
          {{ text('outline.outside') }}
        </h3>
        <ul :class="{ 'ms-3 border-s border-line ps-1': frame }">
          <li v-for="{ object, holder } in entries" :key="object.id" class="row">
            <OutlineItem
              :object="object"
              :language="language"
              :holder="holder"
              :author="authorOf(object)"
              :person="personOf(object)"
              :ends="endsOf(object)"
              :votes="votesOf(object.id)"
              :is-selected="chosen.has(object.id)"
              :is-stop="object.id === current"
              :is-written="object.id === editing"
              @click="click($event, object.id)"
              @dblclick="writeIn(object.id)"
            />
            <OutlineField
              v-if="object.id === editing"
              :host="host"
              :link="link"
              @leave="leaveField"
              @run="runInField"
              @back="closeLink"
            />
            <OutlineActions
              v-else-if="object.id === active"
              :label="actionsLabel(object)"
              :context="context"
              :is-single="selected.length === 1"
              :may-write="selected.length === 1 && mayWriteIn(object)"
              :votes="canGetVotes(object.id) ? (counts.get(object.id) ?? 0) : null"
              :refusals="refusals(object.id)"
              @write="writeIn(object.id)"
              @act="emit('act', $event)"
              @vote="emit('vote', object.id, $event)"
            />
          </li>
        </ul>
      </section>
    </div>
  </SidePanel>
</template>

<style scoped>
/* Everything stays in the document for screen readers and the search of the browser. */
.row {
  content-visibility: auto;
  contain-intrinsic-block-size: auto 52px;
}
</style>
