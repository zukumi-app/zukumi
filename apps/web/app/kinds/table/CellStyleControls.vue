<script setup lang="ts">
import type { ObjectOf } from '@zukumi/model';
import type { CellPlace } from '@zukumi/model/tables';
import type { TextStyleChange } from '~/selection/text-style';
import TextSizeChoice from '~/selection/TextSizeChoice.vue';
import TextStyleControls from '~/selection/TextStyleControls.vue';
import { styleOf } from './cell-style';

/** How the text of some cells looks, also of those that are still empty. */
const { table, cells, side } = defineProps<{
  table: ObjectOf<'table'>;
  cells: readonly CellPlace[];
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{ change: [change: TextStyleChange] }>();
const style = computed(() => styleOf(table, cells));
</script>

<template>
  <TextStyleControls has-color :side="side" :look="style" @change="emit('change', $event)">
    <TextSizeChoice
      is-panel
      :chosen="style.fontSize"
      :usual="null"
      :real="table.props.fontSize"
      @choose="emit('change', { type: 'size', fontSize: $event })"
      @follow="emit('change', { type: 'size', fontSize: null })"
    />
  </TextStyleControls>
</template>
