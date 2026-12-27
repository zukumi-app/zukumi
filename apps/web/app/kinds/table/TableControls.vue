<script setup lang="ts">
import type { ObjectOf, Operation } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import BarPopover from '~/selection/BarPopover.vue';
import LineList from './LineList.vue';

/** Rows, columns and the first row of a table. */
const { table, side } = defineProps<{ table: ObjectOf<'table'>; side: 'top' | 'bottom' }>();
const emit = defineEmits<{ change: [operations: Operation[]] }>();
const text = useText();

function toggleHeader(): void {
  const props = { header: !table.props.header };
  emit('change', [{ op: 'set', object: table.id, props }]);
}
</script>

<template>
  <BarPopover
    v-for="line in ['rows', 'columns'] as const"
    :key="line"
    :side="side"
    :label="text(`table.${line}.all`)"
  >
    <template #button><AppIcon :name="line" /></template>
    <LineList :table="table" :line="line" @change="emit('change', $event)" />
  </BarPopover>
  <BarButton :label="text('table.header')" :pressed="table.props.header" @click="toggleHeader">
    <AppIcon name="tableHeader" />
  </BarButton>
</template>
