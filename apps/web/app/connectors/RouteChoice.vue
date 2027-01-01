<script setup lang="ts">
import { connectorRoutes, type ConnectorProps } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import ChoiceRow from '~/selection/ChoiceRow.vue';
import { routeIcons } from './route-icons';

/** Which way a connector takes. */
const props = withDefaults(
  defineProps<{
    /** Where the choice stands for connectors as a whole. */
    label?: string | undefined;
    chosen?: ConnectorProps['route'] | undefined;
    routes?: readonly ConnectorProps['route'][];
    isUntitled?: boolean;
  }>(),
  { label: undefined, chosen: undefined, routes: () => connectorRoutes },
);
const emit = defineEmits<{ choose: [route: ConnectorProps['route'], event: MouseEvent] }>();
const text = useText();

const items = computed(() =>
  props.routes.map((value) => ({ value, label: text(`connector.${value}`) })),
);
</script>

<template>
  <ChoiceRow
    v-slot="{ value }"
    :label="label ?? text('connector.route')"
    :items="items"
    :chosen="chosen"
    :is-untitled="isUntitled"
    @choose="(route, event) => emit('choose', route, event)"
  >
    <AppIcon :name="routeIcons[value]" />
  </ChoiceRow>
</template>
