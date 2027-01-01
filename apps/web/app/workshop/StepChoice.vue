<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { AgendaStep, WorkshopState } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import MenuButton from '~/look/MenuButton.vue';
import { useAttempt } from './use-attempt';
import type { Workshop } from './use-workshop';

/** Says which step is running and leads to any other one. */
const { workshop, agenda, label } = defineProps<{
  workshop: Workshop;
  agenda: WorkshopState['agenda'];
  label: string;
}>();
const text = useText();
const { attempt } = useAttempt();

const items = computed<DropdownMenuItem[][]>(() => {
  const { current, steps } = agenda;
  return [
    steps.map((step, index) => ({
      label: text('workshop.step', { number: index + 1, count: steps.length }),
      description: step.brief === '' ? text(`agenda.activity.${step.activity.type}`) : step.brief,
      ...(step.id === current ? running : { onSelect: () => void start(step) }),
    })),
  ];
});

/** Can be reached with the arrow keys, so that everybody finds out where the group is. */
const running = {
  slot: 'running',
  'aria-current': 'step',
  'aria-disabled': 'true',
  onSelect: (event: Event) => {
    event.preventDefault();
  },
} as const;

async function start({ id }: AgendaStep): Promise<void> {
  // During an update, a server of the version before may still answer.
  await attempt(() => workshop.startNextStep({ from: agenda.current, to: id }), {
    invalid_request: text('problem.unavailable'),
  });
}
</script>

<template>
  <MenuButton
    :items="items"
    class="flex min-h-9 shrink-0 items-center gap-1 rounded-sm px-1 text-small tabular-nums pointer-coarse:min-h-11"
  >
    {{ label }}
    <AppIcon name="chevron" />
    <template #running-trailing><AppIcon name="check" /></template>
  </MenuButton>
</template>
