<script setup lang="ts">
import type { ObjectOf } from '@zukumi/model';
import { useLaterParts } from '~/loading/use-later-parts';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import BarPopover from '~/selection/BarPopover.vue';
import ColorMark from '~/selection/ColorMark.vue';
import { inkToken } from '~/selection/colors';
import type { CaptionChange, ChangeByKind } from '~/selection/properties';
import { useColorName } from '~/selection/use-color-name';
import { captionLook, hasRoomForCaption } from './caption-bar';
import { connectorBar } from './connector-bar';
import { lineIcon } from './line-icon';
import { captionIcons } from './route-icons';
import TipIcon from './TipIcon.vue';

const { connectors, side, isNarrow } = defineProps<{
  connectors: readonly ObjectOf<'connector'>[];
  side: 'top' | 'bottom';
  /** Only what is in no menu fits. */
  isNarrow: boolean;
}>();
const emit = defineEmits<{
  change: [change: ChangeByKind['connector']];
  changeCaptions: [change: CaptionChange];
  reverse: [];
  addText: [];
}>();
const text = useText();
const nameOf = useColorName();
const { rarePart } = useLaterParts();
const ConnectorPanel = rarePart(() => import('./ConnectorPanel.vue'));
const CaptionPanel = rarePart(() => import('./CaptionPanel.vue'));
const bar = computed(() => connectorBar(connectors));
const ends = ['startTip', 'endTip'] as const;
const line = computed(() => lineIcon(bar.value));
const captions = computed(() => captionLook(connectors));
</script>

<template>
  <template v-for="end in ends" :key="end">
    <BarButton
      v-if="end === 'endTip' && !(isNarrow && captions)"
      :label="text('commands.reverse')"
      :disabled="!bar.canSwap"
      @click="emit('reverse')"
    >
      <AppIcon name="swap" />
    </BarButton>
    <BarPopover
      :side="side"
      :label="text(end === 'startTip' ? 'connector.start' : 'connector.end')"
      :description="bar[end] ? text(`connector.tip.${bar[end]}`) : text('connector.mixed')"
    >
      <template #button><TipIcon :tip="bar[end]" :is-start="end === 'startTip'" /></template>
      <template #default="{ close }">
        <ConnectorPanel :part="end" :bar="bar" @change="emit('change', $event)" @close="close" />
      </template>
    </BarPopover>
  </template>
  <BarPopover
    :side="side"
    :label="text('connector.line')"
    :description="line && bar.route ? text(`connector.${bar.route}`) : text('connector.mixed')"
  >
    <template #button>
      <AppIcon v-if="line" :name="line" />
      <ColorMark v-else :token="undefined" />
    </template>
    <ConnectorPanel part="line" :bar="bar" @change="emit('change', $event)" />
  </BarPopover>
  <BarPopover :side="side" :label="text('connector.color')" :description="nameOf(bar.color)">
    <template #button
      ><ColorMark shape="line" :token="bar.color && inkToken(bar.color)"
    /></template>
    <template #default="{ close }">
      <ConnectorPanel part="color" :bar="bar" @change="emit('change', $event)" @close="close" />
    </template>
  </BarPopover>
  <BarButton
    v-if="bar.labelTarget"
    :label="text('connector.addText')"
    :disabled="!hasRoomForCaption(bar.labelTarget)"
    @click="emit('addText')"
  >
    <AppIcon name="text" />
  </BarButton>
  <BarPopover v-if="captions" :side="side" :label="text('connector.caption.label')">
    <template #button>
      <AppIcon :name="captionIcons[captions.textDirection ?? 'level']" />
    </template>
    <CaptionPanel :look="captions" @change="emit('changeCaptions', $event)" />
  </BarPopover>
</template>
