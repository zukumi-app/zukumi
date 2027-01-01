<script setup lang="ts">
import { connectorTips, inkColors, kinds, shapeStrokeWidths } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import { lineStyleIcons } from '~/look/line-styles';
import BarButton from '~/look/BarButton.vue';
import ColorChoice from '~/selection/ColorChoice.vue';
import { keyAlong, nextIndex, useRovingFocus } from '~/look/roving-focus';
import ChoiceRow from '~/selection/ChoiceRow.vue';
import { inkToken } from '~/selection/colors';
import { lineStylesFor } from '~/selection/line-style-choice';
import type { ChangeByKind } from '~/selection/properties';
import LevelOption from '~/settings/LevelOption.vue';
import { useOffered } from '~/settings/use-offered';
import { habitsOf, type ConnectorBar } from './connector-bar';
import RouteChoice from './RouteChoice.vue';
import TipIcon from './TipIcon.vue';

const { bar, part } = defineProps<{
  bar: ConnectorBar;
  part: 'startTip' | 'endTip' | 'line' | 'color';
}>();
const emit = defineEmits<{ change: [change: ChangeByKind['connector']]; close: [] }>();
const text = useText();
const panel = useTemplateRef<HTMLElement>('panel');
const usual = kinds.connector.defaults();
const routes = ['straight', 'elbow', 'curved'] as const;
const roving = useRovingFocus(panel, part === 'line' ? routes.length : 1, '[aria-pressed="true"]');

// The popover may already be open when the choices finish loading.
onMounted(() => panel.value?.querySelector<HTMLElement>('button[tabindex="0"]')?.focus());

const habits = computed(() => habitsOf(bar));

/** The switches stand below each other, unlike everything above them. */
function switchBeside(key: string, target: Element): HTMLElement | undefined {
  const all = [...(panel.value?.querySelectorAll<HTMLElement>('[role="switch"]:enabled') ?? [])];
  const index = all.findIndex((item) => item === target);
  if (key === 'ArrowUp') return all[index - 1];
  if (key !== 'ArrowDown') return undefined;
  const lastRow = [...(panel.value?.querySelectorAll('[role="group"]') ?? [])].at(-1);
  return index >= 0 || lastRow?.contains(target) === true ? all[index + 1] : undefined;
}

/** Left and right wrap within one property. */
function choiceBeside(event: KeyboardEvent): HTMLElement | undefined {
  const { key, target } = event;
  const hasModifier = [event.altKey, event.ctrlKey, event.metaKey, event.shiftKey].includes(true);
  if (hasModifier || !(target instanceof HTMLButtonElement)) return undefined;
  const row = [...(target.closest('[role="group"]')?.querySelectorAll('button') ?? [])];
  const next = nextIndex(keyAlong(key, panel.value), row.indexOf(target), row.length);
  return next === null ? undefined : row[next];
}

/** Up and down change rows. */
function onKeydown(event: KeyboardEvent): void {
  const { key, target } = event;
  const isWithinRow = part === 'line' && (key === 'ArrowLeft' || key === 'ArrowRight');
  const besideSwitch = target instanceof Element ? switchBeside(key, target) : undefined;
  const beside = besideSwitch ?? (isWithinRow ? choiceBeside(event) : undefined);
  if (beside !== undefined) {
    event.preventDefault();
    beside.focus();
  } else if (!isWithinRow) roving.onKeydown(event);
}

const widths = computed(() =>
  shapeStrokeWidths.map((value: number) => ({ value, label: text('connector.width', { value }) })),
);
const offered = useOffered();
const dashes = computed(() =>
  lineStylesFor(bar.strokeStyle, offered).map((value) => ({
    value,
    label: text(`shape.${value}`),
  })),
);

function chooseTip(tip: (typeof connectorTips)[number]): void {
  emit('change', part === 'startTip' ? { startTip: tip } : { endTip: tip });
  emit('close');
}
</script>

<template>
  <div ref="panel" class="flex flex-col gap-1" @keydown="onKeydown" @focusin="roving.onFocusin">
    <template v-if="part === 'line'">
      <RouteChoice
        is-untitled
        :routes="routes"
        :chosen="bar.route"
        @choose="emit('change', { route: $event })"
      />
      <LevelOption option="lineWidth" :is-in-use="bar.strokeWidth !== usual.strokeWidth">
        <ChoiceRow
          v-slot="{ value }"
          is-untitled
          :label="text('shape.strokeWidth')"
          :items="widths"
          :chosen="bar.strokeWidth"
          @choose="emit('change', { strokeWidth: $event })"
        >
          <AppIcon name="lineSolid" :style="{ strokeWidth: value }" />
        </ChoiceRow>
      </LevelOption>
      <LevelOption option="lineStyle" :is-in-use="bar.strokeStyle !== usual.strokeStyle">
        <ChoiceRow
          v-slot="{ value }"
          is-untitled
          :label="text('shape.strokeStyle')"
          :items="dashes"
          :chosen="bar.strokeStyle"
          @choose="emit('change', { strokeStyle: $event })"
        >
          <AppIcon :name="lineStyleIcons[value]" />
        </ChoiceRow>
      </LevelOption>
      <LevelOption option="lineHabits" :is-in-use="habits.some(({ isInUse }) => isInUse)">
        <USwitch
          v-for="{ name, isIdle } in habits"
          :key="name"
          size="sm"
          :ui="{ label: 'text-small text-ink-soft' }"
          class="flex-row-reverse justify-between gap-2 py-0.5"
          :model-value="bar[name] ?? false"
          :disabled="isIdle"
          :label="text(`connector.${name}`)"
          :description="bar[name] === undefined ? text('connector.mixed') : ''"
          @update:model-value="emit('change', { [name]: $event })"
        />
      </LevelOption>
    </template>
    <ColorChoice
      v-else-if="part === 'color'"
      is-panel
      :colors="inkColors"
      :label="text('connector.color')"
      :token-of="inkToken"
      :chosen="bar.color"
      usual="ink"
      @choose="emit('change', { color: $event })"
      @done="emit('close')"
    />
    <div v-else class="flex flex-col gap-1">
      <BarButton
        v-for="tip in connectorTips"
        :key="tip"
        :label="text(`connector.tip.${tip}`)"
        :pressed="tip === bar[part]"
        @click="chooseTip(tip)"
      >
        <TipIcon :tip="tip" :is-start="part === 'startTip'" />
      </BarButton>
    </div>
  </div>
</template>
