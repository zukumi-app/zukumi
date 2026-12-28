<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import type { Moderation } from './moderation';
import { useAttempt } from './use-attempt';
import type { Workshop } from './use-workshop';

/** Who is in charge, and how that changes. */
const { workshop, own, moderation, present, mayName } = defineProps<{
  workshop: Workshop;
  own: Id;
  moderation: Moderation;
  /** Everybody else on the board. */
  present: readonly PersonRef[];
  /** Whether the person decides who may facilitate at all. */
  mayName: boolean;
}>();
const emit = defineEmits<{ name: [] }>();
const text = useText();
const personName = usePersonName();
const { isBusy, attempt } = useAttempt();

const chosen = shallowRef<Id>();
/** Whoever leaves meanwhile cannot take over any more. */
const successor = computed(() => present.find(({ id }) => id === chosen.value));
const items = computed(() =>
  present.map((person) => ({ value: person.id, label: personName(person) })),
);

const status = computed(() => {
  switch (moderation.who) {
    case 'nobody':
      return text('workshop.moderator.nobody');
    case 'me':
      return text('workshop.moderator.me');
    case 'other':
      return text(moderation.isAway ? 'workshop.moderator.away' : 'workshop.moderator.other', {
        name: personName(moderation.person),
      });
  }
});

async function takeOver(): Promise<void> {
  if (moderation.offer !== 'ask') {
    await attempt(() => workshop.chooseModerator(own));
    return;
  }
  const name = personName(moderation.person);
  if (await attempt(() => workshop.requestModeration())) {
    showNotice({ text: text('workshop.moderator.asked', { name }) });
  }
}

/** The browser does not know what others may do, so the server may refuse. */
function handOn(): void {
  const person = successor.value;
  if (person === undefined) return;
  const refusal = text('workshop.moderator.notAllowed', { name: personName(person) });
  void attempt(() => workshop.chooseModerator(person.id), { invalid_request: refusal });
}
</script>

<template>
  <section class="flex flex-col gap-2">
    <div>
      <h2 class="text-label">{{ text('workshop.moderator.title') }}</h2>
      <p role="status" class="text-small text-ink-soft">{{ status }}</p>
    </div>
    <template v-if="moderation.offer === 'hand_on'">
      <form class="flex items-end gap-2" @submit.prevent="handOn">
        <UFormField :label="text('workshop.moderator.successor')" class="min-w-0 flex-1">
          <USelect
            v-bind="successor === undefined ? {} : { modelValue: successor.id }"
            :items="items"
            :disabled="items.length === 0"
            class="w-full"
            @update:model-value="chosen = $event"
          />
        </UFormField>
        <UButton
          type="submit"
          color="neutral"
          variant="outline"
          :label="text('workshop.moderator.handOn')"
          :disabled="isBusy || successor === undefined"
        />
      </form>
    </template>
    <div class="flex flex-wrap gap-2 empty:hidden">
      <UButton
        v-if="moderation.offer !== 'hand_on'"
        color="neutral"
        variant="outline"
        :label="text('workshop.moderator.takeOver')"
        :disabled="isBusy"
        @click="takeOver"
      />
      <UButton
        v-if="mayName"
        color="neutral"
        variant="outline"
        :label="text('workshop.facilitators.open')"
        @click="emit('name')"
      />
    </div>
  </section>
</template>
