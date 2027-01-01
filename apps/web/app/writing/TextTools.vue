<script setup lang="ts">
import { directionFor, inkColors, usualFontSize, type AnyInk } from '@zukumi/model';
import { useLaterParts } from '~/loading/use-later-parts';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import ColorChoice from '~/selection/ColorChoice.vue';
import { inkToken, paperInkToken } from '~/selection/colors';
import { colorInBar } from './color-in-bar';
import LinkForm from './LinkForm.vue';
import TextSizeChoice from '~/selection/TextSizeChoice.vue';
import type { LargestListed } from '~/selection/text-sizes';
import { sizeInBar } from './size-in-bar';
import { useOffered } from '~/settings/use-offered';
import { offeredSwitches } from './offered-switches';
import type { List } from './text-commands';
import type { BarCommand, ShownFormat } from './writing-contract';
import { textIcons } from './text-icons';
import TextIcon from './TextIcon.vue';
import { lookKeys, type LookKeyName } from './written-keys';

/** Everything that changes how text looks. The choices of a button open beside the buttons. */
const {
  format,
  isOnPaper,
  side = 'top',
} = defineProps<{
  format: ShownFormat;
  isOnPaper: boolean;
  /** Where the panels for size and colour have room. */
  side?: 'top' | 'bottom';
}>();
const emit = defineEmits<{ run: [command: BarCommand]; back: [] }>();
const text = useText();
const { locale } = useI18n();
const { capOf } = useKeyNames();
const look = computed(() => format.look);
const tools = computed(() => format.tools);
const size = computed(() => sizeInBar(format));
const color = computed(() => colorInBar(format));

const offered = useOffered();
const shownSwitches = computed(() => offeredSwitches(offered, look.value.switches));

const lists = ['bullet', 'number', 'check'] as const satisfies readonly List[];
const { rarePart } = useLaterParts();
/** Whoever writes in one direction only never sees the choice, nor loads it. */
const DirectionButton = rarePart(() => import('./DirectionButton.vue'));
const DirectionChoices = rarePart(() => import('./DirectionChoices.vue'));
const offersDirection = computed(
  () => look.value.asksForDirection || directionFor(locale.value) === 'rtl',
);
const open = shallowRef<'link' | 'list' | 'direction' | null>(null);
const linkForm = useTemplateRef<{ begin: () => void }>('linkForm');

const keysFor = (name: LookKeyName) => lookKeys[name].map(capOf);
const tokenOf = (ink: AnyInk) => (isOnPaper ? paperInkToken(ink) : inkToken(ink));

function toggle(panel: 'list' | 'direction'): void {
  open.value = open.value === panel ? null : panel;
}

function run(command: BarCommand): void {
  open.value = null;
  emit('run', command);
}

/** Changes the words while a panel is open. Whoever is in it stays there, for the next step. */
function runFromPanel(command: BarCommand): void {
  const held = document.activeElement;
  emit('run', command);
  if (held instanceof HTMLElement) held.focus();
}

function stepSizes(by: 1 | -1, largest: LargestListed): void {
  runFromPanel({ type: 'step', by, textSize: format.textSize, largest });
}

async function openLink(): Promise<void> {
  open.value = 'link';
  await nextTick();
  linkForm.value?.begin();
}

/** Only one thing is open at a time, whether it stands in a row or in a panel. */
function giveWay({ target }: MouseEvent): void {
  if (target instanceof Element && target.closest('[aria-haspopup]') !== null) open.value = null;
}

function leave(): void {
  open.value = null;
  emit('back');
}

defineExpose({ askLink: openLink });
</script>

<template>
  <!-- What opens lies on the side away from the words. -->
  <div
    class="flex gap-1.5"
    :class="side === 'top' ? 'flex-col-reverse' : 'flex-col'"
    @keydown.esc.stop.prevent="leave"
  >
    <div class="flex items-center gap-1" @click.capture="giveWay">
      <template v-if="tools.includes('switches')">
        <TextSizeChoice
          v-if="size"
          :side="side"
          :chosen="size.own"
          :real="size.shown"
          :usual="size.canFollow ? null : usualFontSize"
          :most="size.most"
          :largest="size.largest"
          @choose="runFromPanel(size.commandFor($event))"
          @follow="runFromPanel(size.commandFor(null))"
          @step="stepSizes($event, size.largest)"
        />
        <BarButton
          v-for="name in shownSwitches"
          :key="name"
          :label="text(`formatting.${name}`)"
          :keys="keysFor(name)"
          :pressed="look.switches.includes(name)"
          @click="run({ type: name })"
        >
          <TextIcon :path="textIcons[name]" />
        </BarButton>
      </template>
      <ColorChoice
        v-if="tools.includes('color')"
        mark="text"
        :side="side"
        :colors="inkColors"
        :label="text('text.color')"
        :token-of="tokenOf"
        :chosen="color.shown"
        usual="ink"
        @choose="runFromPanel(color.commandFor($event))"
      />
      <BarButton
        v-if="tools.includes('link')"
        :label="text('formatting.link')"
        :keys="keysFor('link')"
        :pressed="look.link !== null"
        :aria-expanded="open === 'link'"
        @click="open === 'link' ? leave() : openLink()"
      >
        <AppIcon name="link" />
      </BarButton>
      <BarButton
        v-if="tools.includes('list')"
        :label="text('formatting.list')"
        :pressed="look.list !== undefined && look.list !== null"
        :aria-expanded="open === 'list'"
        @click="toggle('list')"
      >
        <AppIcon name="list" />
      </BarButton>
      <DirectionButton
        v-if="offersDirection"
        :direction="look.direction"
        :aria-expanded="open === 'direction'"
        @click="toggle('direction')"
      />
    </div>

    <div v-if="open === 'list'" class="flex items-center gap-1">
      <BarButton
        v-for="list in lists"
        :key="list"
        :label="text(`formatting.${list}`)"
        :keys="keysFor(list)"
        :pressed="look.list === list"
        @click="run({ type: 'list', list })"
      >
        <TextIcon :path="textIcons[list]" />
      </BarButton>
      <template v-if="look.list !== null">
        <BarButton :label="text('formatting.outdent')" @click="emit('run', { type: 'outdent' })">
          <TextIcon :path="textIcons.outdent" />
        </BarButton>
        <BarButton :label="text('formatting.indent')" @click="emit('run', { type: 'indent' })">
          <TextIcon :path="textIcons.indent" />
        </BarButton>
      </template>
      <BarButton
        v-if="look.list === 'check'"
        :label="text('formatting.tick')"
        :keys="keysFor('tick')"
        @click="run({ type: 'tick' })"
      >
        <AppIcon name="check" />
      </BarButton>
    </div>

    <DirectionChoices
      v-else-if="open === 'direction'"
      :chosen="look.direction"
      @choose="run({ type: 'direction', direction: $event })"
    />

    <LinkForm v-else-if="open === 'link'" ref="linkForm" :link="look.link" @run="run" />
  </div>
</template>
