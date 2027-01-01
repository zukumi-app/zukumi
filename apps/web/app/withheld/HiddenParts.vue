<script setup lang="ts">
import type { BoardObject, DocumentView, Id, WithheldContents } from '@zukumi/model';
import type { BoardView } from '@zukumi/model/service';
import { shortTextOr } from '~/announce/describe-change';
import { announce } from '~/announce/announcer';
import AppIcon from '~/look/AppIcon.vue';
import DialogFrame from '~/look/DialogFrame.vue';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import type { CanvasSize } from '~/rounds/visible-rect';
import { useAttempt } from '~/workshop/use-attempt';
import { hide, show, type Hideable } from './routes';
import {
  countLyingOn,
  holderOf,
  holdsProtected,
  namedHider,
  signsOf,
  veiledFrames,
  type Sign,
} from './signs';
import { useWithheld } from './use-withheld';

/** Everything on the canvas about contents that are hidden from others. */
const { board, own, mayName, shared, view, canvas, turn, mayHide, maySeeAll, isPresenting } =
  defineProps<{
    board: Id;
    /** The person, to tell what others have hidden. */
    own: Id | null;
    /** Not during incognito. */
    mayName: boolean;
    /** The board as everybody sees it. */
    shared: DocumentView;
    view: BoardView;
    canvas: CanvasSize;
    /** Counts up when somebody has hidden or shown something. */
    turn: number;
    mayHide: boolean;
    /** With full access the person sees what anybody has hidden. */
    maySeeAll: boolean;
    /** Others may see the screen now or as far as anybody knows, so nothing hidden appears on it. */
    isPresenting: boolean;
  }>();
const emit = defineEmits<{
  /** Drawn for this person only. */
  preview: [objects: readonly BoardObject[]];
  /** Frames whose contents the person may show. */
  own: [frames: ReadonlySet<Id>];
  /** Nothing has the focus any more. */
  unfocused: [];
}>();

const text = useText();
const problemText = useProblemText();
const personName = usePersonName();
const { isBusy, attempt } = useAttempt();
const { parts, load } = useWithheld(
  board,
  () => mayHide || maySeeAll,
  () => turn,
  (error) => {
    showNotice({ text: problemText(error) });
  },
);
const asking = shallowRef<{
  readonly action: 'hide' | 'show';
  readonly object: BoardObject;
} | null>(null);

watch(
  [parts, () => isPresenting],
  () => {
    emit('preview', isPresenting ? [] : parts.value.flatMap(({ objects }) => objects));
  },
  { immediate: true },
);
watch(
  parts,
  () => {
    emit('own', new Set(parts.value.map(({ id }) => id)));
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  emit('preview', []);
});

const signs = computed(() => signsOf(shared, isPresenting ? [] : parts.value, view, canvas));

/** Nobody could hear otherwise that the contents have come or gone, because they do so all at once. */
const veiled = computed(() => new Map(veiledFrames(shared).map((frame) => [frame.id, frame])));
watch(veiled, (now, before) => {
  for (const [id, frame] of now) {
    if (!before.has(id)) announce(text('hiding.news.hidden', { name: nameOf(frame) }));
  }
  for (const [id, frame] of before) {
    if (now.has(id) || shared.get(id) === undefined) continue;
    announce(text('hiding.news.shown', { name: nameOf(frame) }));
  }
});

function nameOf(object: BoardObject): string {
  return shortTextOr(object, text(`kind.${object.kind}`));
}

function signText(part: WithheldContents): string {
  const hider = namedHider(part, own, mayName);
  return hider === null
    ? text('hiding.sign.own')
    : text('hiding.sign.by', { name: personName(hider) });
}

function placeOf({ rect: { x, y, width, height } }: Sign) {
  return {
    transform: `translate(${String(x)}px, ${String(y)}px)`,
    width: `${String(width)}px`,
    height: `${String(height)}px`,
  };
}
/** Below that, the icon stands alone. */
const roomForWords = 180;

function whatOf({ id, kind }: BoardObject): Hideable {
  return { type: kind === 'frame' ? 'frame' : 'object', id };
}

const question = computed(() => {
  if (asking.value === null) return null;
  const { action, object } = asking.value;
  const name = nameOf(object);
  const isFrame = object.kind === 'frame';
  if (action === 'show') {
    const count = parts.value.find(({ id }) => id === object.id)?.objects.length ?? 0;
    return {
      title: text(isFrame ? 'hiding.show.frame' : 'hiding.show.object', { name }),
      hints: [text('hiding.show.hint', { count })],
      confirm: text('hiding.show.confirm'),
    };
  }
  const above = isFrame ? countLyingOn(object, shared) : 0;
  return {
    title: text(isFrame ? 'hiding.hide.frame' : 'hiding.hide.object', { name }),
    hints: [
      text(isFrame ? 'hiding.hide.hintFrame' : 'hiding.hide.hintObject'),
      ...(above === 0 ? [] : [text('hiding.hide.above', { count: above })]),
    ],
    confirm: text('hiding.hide.confirm'),
  };
});

const problems = (object: BoardObject) => ({
  vote_running: text('hiding.problem.vote'),
  round_running: text('hiding.problem.round'),
  contents_hidden: text('hiding.problem.hidden'),
  not_found: text('hiding.problem.gone'),
  forbidden: text(
    holdsProtected(object, shared, parts.value)
      ? 'hiding.problem.protected'
      : 'hiding.problem.notAllowed',
  ),
});

async function showAgain(object: BoardObject): Promise<void> {
  if (!(await attempt(() => show(board, whatOf(object)), problems(object)))) return;
  showNotice({ text: text('hiding.done.shown') });
  await load();
}

/** The entry of a menu that led here is gone by now, so the dialog cannot give the focus back to it. */
async function stopAsking(): Promise<void> {
  asking.value = null;
  await nextTick();
  if (document.activeElement === document.body) emit('unfocused');
}

async function answer(): Promise<void> {
  if (asking.value === null) return;
  const { action, object } = asking.value;
  await stopAsking();
  if (action === 'show') {
    await showAgain(object);
    return;
  }
  if (!(await attempt(() => hide(board, whatOf(object)), problems(object)))) return;
  showNotice({
    text: text('hiding.done.hidden'),
    action: { label: text('common.undo'), run: () => void showAgain(object) },
  });
  await load();
}

/**
 * The harmless answer comes first, because showing cannot be taken back. A menu that led here still
 * gives the focus back, and the dialog only keeps it a moment after it has opened.
 */
const vFocus = {
  mounted: async (button: HTMLElement) => {
    await nextTick();
    button.focus();
  },
};

const objectOf = (id: Id): BoardObject | undefined =>
  parts.value.flatMap(({ objects }) => objects).find((object) => object.id === id);

defineExpose({
  /** Asks before anything appears or disappears for others. */
  ask: (id: Id) => {
    const part = parts.value.find((each) => each.id === id);
    const object = part === undefined ? shared.get(id) : holderOf(part, shared);
    if (object !== undefined)
      asking.value = { action: part === undefined ? 'hide' : 'show', object };
  },
  /** Something hidden that the person may see. */
  objectOf,
});
</script>

<template>
  <div class="pointer-events-none absolute inset-0 overflow-hidden">
    <div
      v-for="sign in signs"
      :key="sign.object.id"
      class="absolute top-0 left-0 flex items-start justify-end p-1"
      :style="placeOf(sign)"
    >
      <button
        v-if="sign.part"
        type="button"
        class="floating pointer-events-auto flex min-h-6 min-w-6 items-center gap-1 rounded-sm px-1 text-small hover:bg-hover pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        :aria-label="
          text('hiding.sign.open', { sign: signText(sign.part), name: nameOf(sign.object) })
        "
        @click="asking = { action: 'show', object: sign.object }"
      >
        <AppIcon name="hidden" />
        <span v-if="sign.rect.width >= roomForWords" class="pe-1 whitespace-nowrap">
          {{ signText(sign.part) }}
        </span>
      </button>
      <!-- The description of the frame says it to screen readers. -->
      <p
        v-else
        aria-hidden="true"
        class="m-auto flex items-center gap-1 rounded-sm bg-surface px-2 py-1 text-small"
      >
        <AppIcon name="hidden" />
        <span v-if="sign.rect.width >= roomForWords">{{ text('hiding.sign.contents') }}</span>
      </p>
    </div>
  </div>
  <DialogFrame v-if="question" :title="question.title" @close="stopAsking">
    <div class="flex flex-col gap-3">
      <p v-for="hint in question.hints" :key="hint">{{ hint }}</p>
      <div class="flex flex-wrap gap-2">
        <UButton
          v-focus
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          @click="stopAsking"
        />
        <UButton :label="question.confirm" :disabled="isBusy" @click="answer" />
      </div>
    </div>
  </DialogFrame>
</template>
