<script setup lang="ts">
import type { AccountRow, Belongings, Handover, Id, PersonRef } from '@zukumi/model';
import { usePersonName } from '~/people/use-person-name';
import { handOver } from './routes';
import { useAdministrationProblem } from './use-administration-problem';

/**
 * Gives teams without another owner to a member, and personal boards that others use as well to one
 * of them. Names of boards stay secret.
 */
const { account, belongings, hasFailed } = defineProps<{
  account: AccountRow;
  belongings: Belongings | null;
  hasFailed: boolean;
}>();
const emit = defineEmits<{ load: [] }>();

const text = useText();
const formats = useFormats();
const personName = usePersonName();
const problemText = useAdministrationProblem();
const id = useId();

const title = useTemplateRef<HTMLElement>('title');
const chosen = shallowRef<Readonly<Record<Id, Id>>>({});
const isBusy = shallowRef(false);
const problem = shallowRef<unknown>(null);
const newOwner = shallowRef<PersonRef | null>(null);

interface Belonging {
  readonly id: Id;
  readonly label: string;
  readonly people: readonly PersonRef[];
  readonly handover: (to: Id) => Handover;
}

const items = computed<Belonging[]>(() => [
  ...(belongings?.teams ?? []).map(({ team, people }) => ({
    id: team.id,
    label: text('administration.boards.team', { team: team.name }),
    people,
    handover: (to: Id) => ({ team: team.id, to }),
  })),
  ...(belongings?.sharedBoards ?? []).map(({ board, people, lastUsedMonth }) => ({
    id: board,
    label: usedBy(new Intl.ListFormat(formats.value).format(people.map(personName)), lastUsedMonth),
    people,
    handover: (to: Id) => ({ board, to }),
  })),
]);
/** All the administration learns about a board, so that people can talk about the same one. */
function usedBy(names: string, month: string | null): string {
  if (month === null) return text('administration.boards.usedBy', { names });
  const format = new Intl.DateTimeFormat(formats.value, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return text('administration.boards.usedByIn', { names, month: format.format(new Date(month)) });
}

const optionsOf = ({ people }: Belonging) =>
  people.map((person) => ({ value: person.id, label: personName(person) }));
const personFor = ({ id: item, people }: Belonging) =>
  people.find((person) => person.id === chosen.value[item]);

async function give(item: Belonging): Promise<void> {
  const person = personFor(item);
  if (isBusy.value || person === undefined) return;
  isBusy.value = true;
  problem.value = null;
  newOwner.value = null;
  try {
    await handOver(account.person.id, item.handover(person.id));
    newOwner.value = person;
    // The line disappears together with the button that had the focus.
    title.value?.focus();
  } catch (error) {
    problem.value = error;
  } finally {
    isBusy.value = false;
  }
  emit('load');
}
</script>

<template>
  <section class="flex flex-col gap-2">
    <h3 ref="title" tabindex="-1" class="text-label">{{ text('administration.boards.title') }}</h3>
    <div v-if="hasFailed" role="alert" class="flex items-center gap-3">
      <p class="flex-1">{{ text('administration.boards.failed') }}</p>
      <UButton
        color="neutral"
        variant="outline"
        :label="text('common.retry')"
        @click="emit('load')"
      />
    </div>
    <p v-else-if="belongings === null" role="status" class="late text-small">
      {{ text('administration.boards.loading') }}
    </p>
    <template v-else>
      <p class="text-small text-ink-soft">
        {{
          belongings.personalBoards === 0
            ? text('administration.boards.none')
            : text('administration.boards.count', { count: belongings.personalBoards })
        }}
      </p>
      <template v-if="items.length > 0">
        <p v-if="belongings.sharedBoards.length > 0" class="text-small text-ink-soft">
          {{ text('administration.boards.shared', { count: belongings.sharedBoards.length }) }}
        </p>
        <p v-if="account.state === 'active'" class="text-small text-ink-soft">
          {{ text('administration.boards.blockFirst') }}
        </p>
        <ul :aria-label="text('administration.boards.title')" class="divide-y divide-line">
          <li v-for="(item, index) in items" :key="item.id" class="flex flex-col gap-2 py-3">
            <p :id="`${id}-${index}`" class="break-words">
              {{ item.label }}
            </p>
            <form
              v-if="account.state !== 'active'"
              class="flex flex-wrap items-end gap-2"
              :aria-labelledby="`${id}-${index}`"
              @submit.prevent="give(item)"
            >
              <UFormField :label="text('administration.boards.newOwner')" class="min-w-48 flex-1">
                <USelect
                  :model-value="chosen[item.id]"
                  :items="optionsOf(item)"
                  :placeholder="text('administration.boards.choose')"
                  class="w-full"
                  @update:model-value="chosen = { ...chosen, [item.id]: $event }"
                />
              </UFormField>
              <UButton
                type="submit"
                color="neutral"
                variant="outline"
                :label="text('administration.boards.handOver')"
                :aria-describedby="`${id}-${index}`"
                :disabled="personFor(item) === undefined"
              />
            </form>
          </li>
        </ul>
      </template>
    </template>
    <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
    <p role="status" class="empty:hidden">
      {{ newOwner ? text('administration.boards.handedOver', { name: personName(newOwner) }) : '' }}
    </p>
  </section>
</template>
