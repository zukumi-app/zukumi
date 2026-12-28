<script setup lang="ts">
import type { ShareLink } from '@zukumi/model/service';

/** One link with everything that can be done to it. Its address is not known any more. */
const { link, people, isBusy, isCopying } = defineProps<{
  link: ShareLink;
  /** How many would lose access with it. */
  people: number;
  isBusy: boolean;
  /** Replacing copies the new address. */
  isCopying: boolean;
}>();
const emit = defineEmits<{ replace: []; revoke: [] }>();
const text = useText();
const formats = useFormats();
const id = useId();

const isAsking = shallowRef(false);
const cancel = useTemplateRef<{ $el: HTMLElement }>('cancel');
const revoke = useTemplateRef<{ $el: HTMLElement }>('revoke');

const expiry = computed(() =>
  new Intl.DateTimeFormat(formats.value, { dateStyle: 'long', timeStyle: 'short' }).format(
    new Date(link.expiresAt),
  ),
);

// Revoking cannot be undone, so it takes a second step.
async function ask(): Promise<void> {
  isAsking.value = true;
  await nextTick();
  cancel.value?.$el.focus();
}

async function keep(): Promise<void> {
  isAsking.value = false;
  await nextTick();
  revoke.value?.$el.focus();
}
</script>

<template>
  <li class="flex flex-col gap-2 py-3">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div :id="id" class="min-w-52 flex-1">
        <p>{{ text(`share.rights.${link.right}`) }}</p>
        <p class="text-small text-ink-soft">{{ text('links.until', { date: expiry }) }}</p>
        <p class="text-small text-ink-soft">
          {{
            link.usedBy === 0 ? text('links.unused') : text('links.used', { count: link.usedBy })
          }}
        </p>
        <p v-if="link.createdBy.label === 'former_member'" class="text-small text-ink-soft">
          {{ text('links.byFormerMember') }}
        </p>
        <p v-if="link.state === 'replaced'" class="text-small text-ink-soft">
          {{ text('links.replaced') }}
        </p>
      </div>
      <div v-if="!isAsking" class="-ms-3 flex">
        <UButton
          v-if="link.state === 'active'"
          color="neutral"
          variant="ghost"
          :label="text('links.replace')"
          :aria-describedby="id"
          :aria-disabled="isBusy || isCopying"
          @click="emit('replace')"
        />
        <UButton
          ref="revoke"
          color="neutral"
          variant="ghost"
          :label="text('links.revoke')"
          :aria-describedby="id"
          :aria-disabled="isBusy"
          @click="ask"
        />
      </div>
    </div>
    <div v-if="isAsking" role="group" :aria-labelledby="`${id}-ask`" class="flex flex-col gap-2">
      <p :id="`${id}-ask`">
        {{
          people === 0 ? text('links.revokeUnused') : text('links.revokeUsed', { count: people })
        }}
      </p>
      <div class="flex flex-wrap gap-2">
        <UButton
          ref="cancel"
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          @click="keep"
        />
        <UButton
          color="error"
          :label="text('links.revokeNow')"
          :aria-disabled="isBusy"
          @click="emit('revoke')"
        />
      </div>
    </div>
  </li>
</template>
