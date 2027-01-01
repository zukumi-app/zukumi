<script setup lang="ts">
import { captionLookOf, kinds, placeOfCaption, type ObjectOf } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import BarPopover from '~/selection/BarPopover.vue';
import TextSizeChoice from '~/selection/TextSizeChoice.vue';
import TextStyleControls from '~/selection/TextStyleControls.vue';
import LevelOption from '~/settings/LevelOption.vue';
import { hasRoomForCaption, shownSizeOf } from './caption-bar';
import { hasOwnValues, lookOfCaption, type OneCaptionChange } from './caption-style';
import DirectionRow from './DirectionRow.vue';
import { captionIcons } from './route-icons';

/** The look of a single text on a line, which can differ from that of the others. */
const { connector, field, side } = defineProps<{
  connector: ObjectOf<'connector'>;
  field: string;
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{
  change: [change: OneCaptionChange];
  /** Another text on the same line. */
  add: [];
}>();
const text = useText();

const usual = kinds.connector.defaults();
const look = computed(() => captionLookOf(connector.props, field));
const size = computed(() => shownSizeOf(connector, [field]));
/** `null` while it follows the line. */
const ownSize = computed(() => {
  const isOwn = placeOfCaption(connector.props, field)?.fontSize !== undefined;
  return isOwn || size.value !== look.value.fontSize ? size.value : null;
});
</script>

<template>
  <LevelOption
    :key="field"
    option="captionDirection"
    :is-in-use="look.textDirection !== usual.textDirection"
  >
    <BarPopover
      :side="side"
      :label="text('connector.caption.direction')"
      :description="text(`connector.caption.${look.textDirection}`)"
    >
      <template #button><AppIcon :name="captionIcons[look.textDirection]" /></template>
      <template #default="{ close }">
        <DirectionRow
          :chosen="look.textDirection"
          @choose="(emit('change', { type: 'direction', textDirection: $event }), close())"
        />
      </template>
    </BarPopover>
  </LevelOption>
  <TextSizeChoice
    :side="side"
    :chosen="ownSize"
    :real="size"
    :usual="null"
    @choose="emit('change', { type: 'size', fontSize: $event })"
    @follow="emit('change', { type: 'size', fontSize: null })"
    @step="emit('change', { type: 'step', by: $event })"
  />
  <TextStyleControls
    :side="side"
    :look="lookOfCaption(connector, field)"
    has-color
    @change="emit('change', $event)"
  />
  <BarButton
    :label="text('connector.caption.follow')"
    :disabled="!hasOwnValues(connector, field)"
    @click="emit('change', { type: 'follow' })"
  >
    <AppIcon name="reset" />
  </BarButton>
  <BarButton
    :label="text('connector.addText')"
    :disabled="!hasRoomForCaption(connector)"
    @click="emit('add')"
  >
    <AppIcon name="text" />
  </BarButton>
</template>
