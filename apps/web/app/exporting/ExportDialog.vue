<script setup lang="ts">
import type { Figure } from '@zukumi/engine';
import type { Drawing } from '@zukumi/engine/export';
import { can, type DocumentView, type Id, type Rect } from '@zukumi/model';
import type { BoardDetails, PeopleOnBoard } from '@zukumi/model/service';
import { ownHabits } from '~/session/habits';
import {
  targetsOf,
  usualPart,
  type ExportPurpose,
  type ExportStart,
  type Format,
  type Look,
  type Part,
} from './choices';
import ExportRight from './ExportRight.vue';
import { lastChoice, lastPrint, rememberChoice, rememberPrint } from './last-choice';
import PartChoice from './PartChoice.vue';
import PreviewHints from './PreviewHints.vue';
import { useBoardExport } from './use-board-export';
import { useEarlyConfirmation } from './use-early-confirmation';
import { useExportContents } from './use-export-contents';
import { useExportItems } from './use-export-items';
import { usePrinting } from './use-printing';

/**
 * Saves a part of the board as a file or prints it. The board stays as it was at the beginning,
 * without what has been taken away since.
 */
const {
  purpose,
  board,
  view,
  start,
  area,
  selection,
  unreadable,
  votes,
  notePaper,
  mayName,
  mayExport,
  viewNow,
  nameOf,
  figureOf,
  loadPeople,
  loadPicture,
} = defineProps<{
  purpose: ExportPurpose;
  board: BoardDetails;
  view: DocumentView;
  /** What the person has asked for. Everything else is offered as well. */
  start: ExportStart;
  /** Drawn on the board and confirmed, so it goes on without another question. */
  area: Rect | null;
  selection: readonly Id[];
  /** Objects of the board that are missing here. */
  unreadable: number;
  /** Result of the last vote. Empty as long as people are voting. */
  votes: ReadonlyMap<Id, number>;
  /** How the person sees notes on the board. */
  notePaper: Look['notePaper'];
  /** What holds now. Asked also after the dialog has closed, as a file may take longer. */
  mayName: () => boolean;
  mayExport: () => boolean;
  viewNow: () => DocumentView | null;
  nameOf: (account: Id) => string | null;
  figureOf: (account: Id) => Figure | null;
  /** Nobody while nobody may be named. */
  loadPeople: () => Promise<PeopleOnBoard>;
  loadPicture: (media: Id) => Promise<ImageBitmap>;
}>();
const emit = defineEmits<{ close: []; draw: []; settings: [] }>();

const text = useText();
const { source, still, hasFailed, working, mayTake, decimal, fail, save } = useBoardExport({
  board,
  view: () => viewNow() ?? view,
  votes,
  ...{ mayName, mayExport, nameOf, figureOf, loadPeople, loadPicture },
});

const { contents, titles } = useExportContents(still, [...selection], (number) =>
  text('exporting.untitled', { number }),
);

const isPrinting = purpose === 'print';
const lastSaved = isPrinting ? null : lastChoice(ownHabits);
const lastPrinted = isPrinting ? lastPrint(ownHabits) : null;
const last = lastSaved ?? lastPrinted;
/** On paper as in a document every frame gets a page of its own. */
const format = shallowRef<Format>(lastSaved?.format ?? 'pdf');
const part = shallowRef<Part>(usualPart(format.value, contents.value, start, last?.part ?? null));
const chosenFrames = shallowRef<Id[]>([...contents.value.frames]);
const wantedScale = shallowRef<Look['scale']>(last?.look.scale ?? 2);
/** Light letters would be lost on paper. */
const scheme = shallowRef<Look['scheme']>(lastSaved?.look.scheme ?? 'light');
/** On paper a background only costs ink. */
const hasBackground = shallowRef(last?.look.background ?? !isPrinting);
const isRaised = shallowRef((last?.look.notePaper ?? notePaper) === 'raised');

/** A table has words only, so nothing about looks matters. */
const isPicture = computed(() => format.value !== 'csv');
/** Whoever chooses nothing but a table wants the table itself. */
const chosenTable = computed(() => {
  const [only, other] = part.value === 'selection' ? contents.value.selection : [];
  const object = only === undefined || other !== undefined ? undefined : view.get(only);
  return object?.kind === 'table' ? object : null;
});
/** A document shows a whole board best with a page for each frame. */
watch(format, (chosen) => {
  if (chosen === 'pdf' && part.value === 'board')
    part.value = usualPart(chosen, contents.value, 'board', null);
});

/** Null while they are being drawn. */
const drawings = shallowRef<readonly Drawing[] | null>(null);
/** Takes the same room whatever there is to show, so that no choice moves under the pointer. */
const stage = useTemplateRef<HTMLElement>('stage');
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const actions = useTemplateRef<HTMLElement>('actions');
const id = useId();

const paperAtFirst = {
  paper: lastPrinted?.paper ?? 'a4',
  isSpread: lastPrinted?.isSpread ?? false,
};
const printing = usePrinting(source, drawings, paperAtFirst, mayTake);
const { paper, isSpread, sheets } = printing;
const { formatItems, schemeItems, paperItems, spreadItems } = useExportItems(
  computed(() => part.value === 'frames'),
);
const spread = computed({
  get: (): 'several' | 'one' => (isSpread.value ? 'several' : 'one'),
  set: (chosen: 'several' | 'one') => {
    isSpread.value = chosen === 'several';
  },
});

const missing = computed(() => source.value?.missingIn(drawings.value ?? []) ?? 0);
const sizeItems = computed(() => {
  const [drawing] = drawings.value ?? [];
  return drawing === undefined || source.value === null
    ? [{ value: wantedScale.value, label: `${decimal(wantedScale.value)}×` }]
    : source.value.sizesOf(drawing).map(({ scale, width, height }) => ({
        value: scale,
        label: text('exporting.sizes', { scale, width: decimal(width), height: decimal(height) }),
      }));
});
/** Large boards have fewer sizes, and then the largest one stands for all above it. */
const scale = computed({
  get: () =>
    sizeItems.value.find(({ value }) => value === wantedScale.value)?.value ??
    sizeItems.value.at(-1)?.value ??
    wantedScale.value,
  set: (chosen: Look['scale']) => {
    wantedScale.value = chosen;
  },
});
const look = computed<Look>(() => ({
  scale: scale.value,
  scheme: scheme.value,
  background: hasBackground.value,
  notePaper: isRaised.value ? 'raised' : 'flat',
}));
const smallText = computed(() => {
  const size =
    (isPrinting
      ? source.value?.smallestPrintedText(sheets.value)
      : source.value?.smallestText(drawings.value ?? [])) ?? null;
  return size !== null && source.value?.isHardToRead(size) === true ? size : null;
});

const targets = computed(() =>
  targetsOf({ part: part.value, frames: chosenFrames.value, area }, contents.value),
);

/** Another choice may have been made while the drawings were on their way. */
watch(
  [source, part, chosenFrames],
  async ([opened, chosenPart, shownFrames]) => {
    drawings.value = null;
    if (opened === null) return;
    hasFailed.value = false;
    const isCurrent = () =>
      source.value === opened && part.value === chosenPart && chosenFrames.value === shownFrames;
    try {
      const drawn = await opened.draw(targets.value);
      if (isCurrent()) drawings.value = drawn;
    } catch (error) {
      if (isCurrent()) fail(error);
    }
  },
  { immediate: true },
);

watch(
  [drawings, canvas, look, sheets],
  ([drawn]) => {
    const [drawing] = drawn ?? [];
    const [sheet] = sheets.value;
    const first =
      isPrinting && sheet !== undefined ? { ...sheet.drawing, view: sheet.view } : drawing;
    if (first === undefined || canvas.value === null) return;
    hasFailed.value = false;
    const room = Math.min(stage.value?.clientWidth ?? 0, 480);
    source.value?.preview(canvas.value, first, look.value, room).catch(fail);
  },
  { flush: 'post' },
);

/** The choice is made, but what goes into the file still has to be drawn on the board. */
const isAreaMissing = computed(() => part.value === 'area' && area === null);
const isShown = computed(
  () =>
    isPicture.value &&
    !isAreaMissing.value &&
    !hasFailed.value &&
    drawings.value !== null &&
    drawings.value.length > 0,
);

let isMakingWay = false;

function drawArea(): void {
  isMakingWay = true;
  remember();
  emit('draw');
}

/** Whoever wants the same as the last time only has to confirm. */
function focusSubmit(event: Event): void {
  event.preventDefault();
  actions.value?.querySelector<HTMLElement>('[type="submit"]')?.focus();
}

/** The surface for the box has the focus by then. */
function keepFocus(event: Event): void {
  if (isMakingWay) event.preventDefault();
}

/** Of the size it is the wish, because the next board may allow it. */
function remember(): void {
  const kept = { part: part.value, look: { ...look.value, scale: wantedScale.value } };
  if (isPrinting) {
    rememberPrint(ownHabits, { ...kept, paper: paper.value, isSpread: isSpread.value });
  } else {
    rememberChoice(ownHabits, { ...kept, format: format.value });
  }
}

const { hasAsked, confirm, take } = useEarlyConfirmation(
  area !== null,
  [
    ...[format, part, chosenFrames, paper, isSpread],
    ...[wantedScale, scheme, hasBackground, isRaised],
  ],
  hasFailed,
);

async function finish(): Promise<void> {
  if (drawings.value === null) {
    confirm();
    return;
  }
  if (drawings.value.length === 0) return;
  remember();
  if (isPrinting) {
    if (await printing.print(look.value)) emit('close');
    return;
  }
  // Nobody has to wait for the file.
  void save(format.value, targets.value, look.value, chosenTable.value);
  emit('close');
}

const isBusy = computed(() => working.value !== null || printing.isPreparing.value);
const isReady = computed(() =>
  isPrinting
    ? printing.isPossible.value
    : working.value === null && drawings.value !== null && drawings.value.length > 0,
);

watch(drawings, (drawn) => {
  if (drawn !== null && take()) void finish();
});

const mayLimit = computed(() => can(board.right, 'change_settings'));
</script>

<template>
  <UModal
    open
    :title="text(isPrinting ? 'exporting.print.title' : 'exporting.title')"
    :ui="{ footer: 'border-t border-line' }"
    :content="{ onOpenAutoFocus: focusSubmit, onCloseAutoFocus: keepFocus }"
    @update:open="emit('close')"
  >
    <template #body>
      <form
        :id="id"
        class="flex flex-col gap-4"
        @submit.prevent="isAreaMissing ? drawArea() : finish()"
      >
        <div
          ref="stage"
          class="flex min-h-80 flex-col sm:min-h-72 justify-center gap-2 rounded-md border border-line bg-sunken p-3 text-center"
        >
          <p v-if="hasFailed" role="alert">{{ text('exporting.failed') }}</p>
          <p v-else-if="isAreaMissing">{{ text('exporting.area.about') }}</p>
          <p v-else-if="!isPicture">
            {{ text(chosenTable === null ? 'exporting.aboutTable' : 'exporting.aboutOneTable') }}
          </p>
          <p v-else-if="drawings === null" role="status" class="late text-ink-soft">
            {{ text('exporting.preparing') }}
          </p>
          <p v-else-if="drawings.length === 0" role="status" class="text-ink-soft">
            {{ text(part === 'frames' ? 'exporting.noFrame' : 'exporting.empty') }}
          </p>
          <div v-show="isShown" class="relative min-h-16 flex-1">
            <canvas
              ref="canvas"
              role="img"
              :aria-label="text('exporting.preview')"
              class="absolute inset-0 m-auto max-h-full max-w-full"
              :class="{ 'on-paper': isPrinting }"
            />
          </div>
          <PreviewHints
            v-if="isShown"
            :purpose="purpose"
            :format="format"
            :part="part"
            :drawings="drawings?.length ?? 0"
            :sheets="sheets.length"
            :has-frames="contents.frames.length > 0"
            :small-text="smallText === null ? null : decimal(smallText)"
            :missing="missing"
          />
        </div>
        <p v-if="unreadable > 0" role="status">
          {{ text('exporting.unreadable', { count: unreadable }) }}
        </p>

        <URadioGroup
          v-if="!isPrinting"
          v-model="format"
          orientation="horizontal"
          :ui="{ fieldset: 'grid grid-cols-2 gap-x-5' }"
          :legend="text('exporting.format')"
          :items="formatItems"
        />
        <PartChoice
          v-model:part="part"
          v-model:frames="chosenFrames"
          :contents="contents"
          :titles="titles"
        />
        <template v-if="isPrinting">
          <URadioGroup
            v-model="paper"
            orientation="horizontal"
            :ui="{ fieldset: 'gap-x-5' }"
            :legend="text('exporting.print.paper')"
            :items="paperItems"
          />
          <URadioGroup
            v-model="spread"
            :legend="text('exporting.print.layout')"
            :items="spreadItems"
          />
        </template>
        <UFormField v-if="!isPrinting && format === 'png'" :label="text('exporting.size')">
          <USelect v-model="scale" :items="sizeItems" :disabled="!isShown" class="w-full" />
        </UFormField>
        <template v-if="isPicture">
          <URadioGroup
            v-if="!isPrinting"
            v-model="scheme"
            orientation="horizontal"
            :ui="{ fieldset: 'gap-x-5' }"
            :legend="text('exporting.colors')"
            :items="schemeItems"
          />
          <div class="flex flex-wrap gap-x-6 gap-y-2">
            <UCheckbox
              :model-value="hasBackground"
              :label="text('exporting.background')"
              @update:model-value="hasBackground = $event === true"
            />
            <UCheckbox
              :model-value="isRaised"
              :label="text('exporting.raised')"
              @update:model-value="isRaised = $event === true"
            />
          </div>
        </template>

        <p v-if="board.authorDisplay !== 'never'" class="text-small text-ink-soft">
          {{ text(isPrinting ? 'exporting.print.writers' : 'exporting.writers') }}
        </p>
      </form>
      <ExportRight
        v-if="mayLimit && !isPrinting"
        :right="board.exportRight"
        @settings="emit('settings')"
      />
    </template>
    <!-- Always in view, however many choices there are. -->
    <template #footer>
      <div ref="actions" class="flex w-full flex-wrap items-center gap-3">
        <p v-if="printing.hasFailed.value" role="alert" class="basis-full">
          {{ text('exporting.print.failed') }}
        </p>
        <p v-else-if="hasFailed && hasAsked" role="alert" class="basis-full">
          {{ text('exporting.failed') }}
        </p>
        <UButton
          v-if="isAreaMissing"
          :form="id"
          type="submit"
          :label="text('exporting.area.draw')"
        />
        <template v-else>
          <UButton
            :form="id"
            type="submit"
            :label="text(isPrinting ? 'exporting.print.start' : 'exporting.download')"
            :aria-disabled="!isReady"
          />
          <UButton
            v-if="part === 'area'"
            color="neutral"
            variant="ghost"
            :label="text('exporting.area.again')"
            @click="drawArea"
          />
        </template>
        <span role="status" class="text-ink-soft empty:sr-only">{{
          isBusy ? text(isPrinting ? 'exporting.print.working' : 'exporting.working') : ''
        }}</span>
      </div>
    </template>
  </UModal>
</template>

<style scoped>
.on-paper {
  background: white;
}
</style>
