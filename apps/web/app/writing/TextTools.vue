<script setup lang="ts">
import { inkColors, type InkColor } from '@zukumi/model';
import { directionFor } from '~~/i18n/languages';
import { useLaterParts } from '~/loading/use-later-parts';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import ColorSwatches from '~/look/ColorSwatches.vue';
import { inkToken, paperInkToken } from '~/selection/colors';
import ColorMark from '~/selection/ColorMark.vue';
import { addressFrom, openAddress } from './address';
import { switches, type List, type TextCommand, type TextLook } from './text-commands';
import type { BarWish } from './text-field';
import { textIcons } from './text-icons';
import TextIcon from './TextIcon.vue';
import { lookKeys, type LookKeyName } from './written-keys';

/** Everything that changes how text looks. The choices of a button open beside the buttons. */
const { look, isOnPaper } = defineProps<{ look: TextLook; isOnPaper: boolean }>();
const emit = defineEmits<{ run: [command: TextCommand]; back: [] }>();
const text = useText();
const { locale } = useI18n();
const { capOf } = useKeyNames();

const lists = ['bullet', 'number', 'check'] as const satisfies readonly List[];
const { rarePart } = useLaterParts();
/** Whoever writes in one direction only never sees the choice, nor loads it. */
const DirectionButton = rarePart(() => import('./DirectionButton.vue'));
const DirectionChoices = rarePart(() => import('./DirectionChoices.vue'));
const offersDirection = computed(
  () => look.asksForDirection || directionFor(locale.value) === 'rtl',
);
const open = shallowRef<'color' | 'link' | 'list' | 'direction' | null>(null);
const root = useTemplateRef<HTMLElement>('root');
const address = shallowRef('');
const isWrong = shallowRef(false);

const keysFor = (name: LookKeyName) => lookKeys[name].map(capOf);
const tokenOf = (color: InkColor) => (isOnPaper ? paperInkToken(color) : inkToken(color));

function toggle(panel: 'color' | 'list' | 'direction'): void {
  open.value = open.value === panel ? null : panel;
}

function run(command: TextCommand): void {
  open.value = null;
  emit('run', command);
}

async function openLink(): Promise<void> {
  open.value = 'link';
  address.value = look.link ?? '';
  isWrong.value = false;
  await nextTick();
  root.value?.querySelector('input')?.select();
}

function link(): void {
  const href = addressFrom(address.value);
  isWrong.value = href === null;
  if (href !== null) run({ type: 'link', href });
}

function leave(): void {
  open.value = null;
  emit('back');
}

function ask(wish: BarWish): void {
  if (wish === 'link') void openLink();
  else root.value?.querySelector('button')?.focus();
}

defineExpose({ ask });
</script>

<template>
  <div ref="root" class="flex flex-col gap-1.5" @keydown.esc.stop.prevent="leave">
    <div class="flex items-center gap-1">
      <BarButton
        v-for="name in switches"
        :key="name"
        :label="text(`formatting.${name}`)"
        :keys="keysFor(name)"
        :pressed="look.switches.includes(name)"
        @click="run({ type: name })"
      >
        <TextIcon :path="textIcons[name]" />
      </BarButton>
      <BarButton
        :label="text('text.color')"
        :aria-expanded="open === 'color'"
        @click="toggle('color')"
      >
        <ColorMark :token="look.color === undefined ? undefined : tokenOf(look.color ?? 'ink')" />
      </BarButton>
      <BarButton
        :label="text('formatting.link')"
        :keys="keysFor('link')"
        :pressed="look.link !== null"
        :aria-expanded="open === 'link'"
        @click="open === 'link' ? leave() : openLink()"
      >
        <AppIcon name="link" />
      </BarButton>
      <BarButton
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

    <div v-if="open === 'color'" class="flex items-center gap-1">
      <ColorSwatches
        :colors="inkColors"
        :label="text('text.color')"
        :token-of="tokenOf"
        :chosen="look.color === null ? 'ink' : look.color"
        @choose="run({ type: 'color', color: $event === 'ink' ? null : $event })"
      />
    </div>

    <div v-else-if="open === 'list'" class="flex items-center gap-1">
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

    <form v-else-if="open === 'link'" class="flex flex-col gap-1.5" @submit.prevent="link">
      <div class="flex items-center gap-1.5">
        <!-- The only thing here that takes the focus from the text. -->
        <div class="min-w-0 flex-1" @pointerdown.stop @mousedown.stop>
          <UInput
            v-model="address"
            class="w-full"
            :aria-label="text('formatting.address')"
            :placeholder="text('formatting.address')"
            :aria-invalid="isWrong"
            aria-describedby="link-problem"
            autocomplete="off"
            inputmode="url"
          />
        </div>
        <UButton type="submit" size="md" :label="text('formatting.saveLink')" />
        <BarButton
          v-if="look.link !== null"
          :label="text('formatting.openLink')"
          @click="openAddress(look.link)"
        >
          <AppIcon name="outside" />
        </BarButton>
        <BarButton
          v-if="look.link !== null"
          :label="text('formatting.removeLink')"
          @click="run({ type: 'link', href: null })"
        >
          <AppIcon name="close" />
        </BarButton>
      </div>
      <p v-if="isWrong" id="link-problem" role="alert" class="text-small text-danger">
        {{ text('formatting.wrongAddress') }}
      </p>
    </form>
  </div>
</template>
