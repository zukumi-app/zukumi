<script setup lang="ts">
import { accountDeletion, type AccountRow, type Belongings } from '@zukumi/model/service';
import { useMoment } from './use-moment';

/** Says what goes, what stays and from when it is final, before anything happens. */
const { account, belongings, isBusy } = defineProps<{
  account: AccountRow;
  /** `null` as long as nobody knows what would be lost. Then nothing can be ordered. */
  belongings: Belongings | null;
  isBusy: boolean;
}>();
const emit = defineEmits<{ order: [boardsUsedByOthers: number]; takeBack: [] }>();

/** The server decides about the exact time and names it in its answer. */
const delayMs = 24 * 60 * 60 * 1000;

const text = useText();
const moment = useMoment();
const id = useId();

const askedAt = shallowRef<number | null>(null);
/** Boards that others lose with the account. The person has to agree to exactly this number. */
const lost = computed(() => belongings?.boardsUsedByOthers ?? 0);
const agreedTo = shallowRef(0);
const mayOrder = computed(() => belongings !== null && agreedTo.value === lost.value);
const title = useTemplateRef<HTMLElement>('title');
const cancel = useTemplateRef<{ $el: HTMLElement }>('cancel');
const start = useTemplateRef<{ $el: HTMLElement }>('start');

// Whoever has agreed to other boards has to be asked again.
watch(lost, () => {
  agreedTo.value = 0;
});

function order(): void {
  if (mayOrder.value) emit('order', agreedTo.value);
}

async function ask(): Promise<void> {
  agreedTo.value = 0;
  askedAt.value = Date.now();
  await nextTick();
  cancel.value?.$el.focus();
}

async function keep(): Promise<void> {
  askedAt.value = null;
  await nextTick();
  start.value?.$el.focus();
}

// The button that had the focus disappears with every change.
watch(
  () => account.state,
  async (state, before) => {
    if (state !== 'deleting' && before !== 'deleting') return;
    askedAt.value = null;
    await nextTick();
    title.value?.focus();
  },
);
</script>

<template>
  <section class="flex flex-col items-start gap-2 border-t border-line pt-6">
    <h3 ref="title" tabindex="-1" class="text-label">
      {{ text('administration.deletion.title') }}
    </h3>
    <template v-if="account.deletionAt !== null">
      <p :id="`${id}-until`" class="text-small text-ink-soft">
        {{
          accountDeletion.isOffered
            ? text('administration.deletion.until', { time: moment(account.deletionAt) })
            : text('administration.deletion.paused')
        }}
      </p>
      <UButton
        color="neutral"
        variant="outline"
        :label="text('administration.deletion.cancel')"
        :aria-describedby="`${id}-until`"
        :disabled="isBusy"
        @click="emit('takeBack')"
      />
    </template>
    <div v-else-if="askedAt !== null" role="group" :aria-labelledby="`${id}-ask`">
      <div :id="`${id}-ask`" class="flex flex-col gap-2">
        <p>{{ text('administration.deletion.goes') }}</p>
        <p v-if="belongings && belongings.teams.length > 0">
          {{ text('administration.deletion.teams', { count: belongings.teams.length }) }}
        </p>
        <p v-if="belongings && belongings.personalBoards > 0">
          {{ text('administration.deletion.boards', { count: belongings.personalBoards }) }}
        </p>
        <p v-if="lost > 0">{{ text('administration.deletion.shared', { count: lost }) }}</p>
        <p>{{ text('administration.deletion.stays') }}</p>
        <p>{{ text('administration.deletion.when', { time: moment(askedAt + delayMs) }) }}</p>
      </div>
      <UCheckbox
        v-if="lost > 0"
        class="mt-4"
        :model-value="agreedTo === lost"
        :label="text('administration.deletion.sharedToo', { count: lost })"
        @update:model-value="agreedTo = $event === true ? lost : 0"
      />
      <div class="mt-4 flex flex-wrap gap-2">
        <UButton
          ref="cancel"
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          @click="keep"
        />
        <UButton
          color="error"
          :label="text('administration.deletion.confirm')"
          :disabled="isBusy || !mayOrder"
          @click="order"
        />
      </div>
    </div>
    <UButton
      v-else
      ref="start"
      color="error"
      variant="outline"
      :label="text('administration.deletion.start')"
      @click="ask"
    />
  </section>
</template>
