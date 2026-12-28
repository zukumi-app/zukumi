<script setup lang="ts">
import { guestJoinSchema, guestNameCharacters } from '@zukumi/model/service';

const { isBusy } = defineProps<{ isBusy: boolean }>();
const emit = defineEmits<{ join: [name: string] }>();
const text = useText();

// Outlives a look at the privacy notice.
const name = useState('guest-name', () => '');
const finding = shallowRef<'nameMissing' | 'nameInvalid' | null>(null);

function submit(): void {
  const { data } = guestJoinSchema.shape.name.safeParse(name.value);
  if (data !== undefined) {
    finding.value = null;
    emit('join', data);
  } else finding.value = name.value.trim() === '' ? 'nameMissing' : 'nameInvalid';
}
</script>

<template>
  <form class="flex flex-col gap-4" novalidate @submit.prevent="submit">
    <UFormField
      :label="text('join.name')"
      v-bind="finding === null ? {} : { error: text(`join.${finding}`) }"
      required
      :ui="{ label: 'after:hidden' }"
    >
      <UInput
        v-model="name"
        name="name"
        autocomplete="name"
        autofocus
        :maxlength="guestNameCharacters"
        class="w-full"
      />
    </UFormField>
    <p class="text-small text-ink-soft">
      {{ text('join.privacy') }}
      <RouterLink to="/privacy" class="block w-fit py-1.5 text-ink underline underline-offset-4">
        {{ text('signIn.privacyLink') }}
      </RouterLink>
    </p>
    <div><UButton type="submit" :label="text('join.join')" :aria-disabled="isBusy" /></div>
  </form>
</template>
