<script setup lang="ts">
import { recordedActionSchema, type Id, type PersonRef, type RecordedAction } from '@zukumi/model';
import AuditEntry from '~/administration/AuditEntry.vue';
import { loadAccounts } from '~/administration/routes';
import { useAudit } from '~/administration/use-audit';
import { usePersonName } from '~/people/use-person-name';

definePageMeta({ areas: ['administration', 'account', 'sharing'] });

const everything = 'all';

const text = useText();
const problemText = useProblemText();
const personName = usePersonName();
const audit = useAudit();
const { events, isLoading, problem, hasMore } = audit;

const action = shallowRef<RecordedAction | typeof everything>(everything);
const actor = shallowRef<Id>(everything);
const persons = shallowRef<PersonRef[]>([]);
const entries = useTemplateRef<HTMLElement>('entries');

const actionItems = computed(() => [
  { value: everything, label: text('administration.audit.allActions') } as const,
  ...recordedActionSchema.options.map((value) => ({
    value,
    label: text(`administration.audit.action.${value}`),
  })),
]);
const actorItems = computed(() => [
  { value: everything, label: text('administration.audit.everybody') },
  ...persons.value.map((person) => ({ value: person.id, label: personName(person) })),
]);

function show(): Promise<void> {
  return audit.show({
    action: action.value === everything ? null : action.value,
    actor: actor.value === everything ? null : actor.value,
  });
}

/** The button disappears with the last page, so the focus moves to the list. */
async function loadMore(): Promise<void> {
  await audit.loadMore();
  if (hasMore.value || problem.value !== null) return;
  await nextTick();
  entries.value?.focus();
}

async function loadPersons(): Promise<void> {
  try {
    persons.value = (await loadAccounts()).map(({ person }) => person);
  } catch {
    // The log is still readable, only the choice of a person stays empty.
    persons.value = [];
  }
}

watch([action, actor], show);
void show();
void loadPersons();
</script>

<template>
  <section class="flex flex-col gap-6" aria-labelledby="audit">
    <h2 id="audit" class="text-title">{{ text('administration.pages.audit') }}</h2>
    <p class="max-w-[70ch] text-ink-soft">{{ text('administration.audit.hint') }}</p>

    <div class="flex flex-wrap gap-3">
      <UFormField :label="text('administration.audit.filterAction')" class="min-w-60 flex-1">
        <USelect v-model="action" :items="actionItems" class="w-full" />
      </UFormField>
      <UFormField
        v-if="persons.length > 0"
        :label="text('administration.audit.filterActor')"
        class="min-w-60 flex-1"
      >
        <USelectMenu
          v-model="actor"
          value-key="value"
          :items="actorItems"
          :search-input="{ placeholder: text('administration.audit.search') }"
          class="w-full"
        >
          <template #empty>{{ text('administration.audit.noPerson') }}</template>
        </USelectMenu>
      </UFormField>
    </div>

    <ol
      v-if="events.length > 0"
      ref="entries"
      tabindex="-1"
      :aria-label="text('administration.audit.list')"
      class="divide-y divide-line"
    >
      <AuditEntry v-for="event in events" :key="event.id" :event="event" />
    </ol>

    <div v-if="problem" role="alert" class="flex flex-col items-start gap-3">
      <p>{{ problemText(problem) }}</p>
      <UButton
        color="neutral"
        variant="outline"
        :label="text('common.retry')"
        @click="audit.loadMore"
      />
    </div>
    <div v-else class="flex flex-col items-start gap-3">
      <p role="status" class="empty:hidden">
        <template v-if="isLoading">{{ text('administration.audit.loading') }}</template>
        <template v-else-if="events.length === 0">
          {{ text('administration.audit.empty') }}
        </template>
      </p>
      <UButton
        v-if="hasMore"
        color="neutral"
        variant="outline"
        :label="text('administration.audit.more')"
        @click="loadMore"
      />
    </div>
  </section>
</template>
