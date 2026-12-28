<script setup lang="ts">
import { addressIn } from '~/kinds/link_card/address-in-text';
import { useFocusFirst } from '~/look/focus-first';

/** Asks for the address of a new link card. */
const emit = defineEmits<{ link: [url: string] }>();
const text = useText();
const form = useTemplateRef<HTMLElement>('form');
useFocusFirst(form);

const address = shallowRef('');
/** Said only once somebody is done typing, and until the address is right. */
const isWrong = shallowRef(false);
watch(address, (typed) => {
  if (addressIn(typed) !== null) isWrong.value = false;
});

function insert(): void {
  const url = addressIn(address.value);
  if (url !== null) {
    emit('link', url);
    return;
  }
  isWrong.value = true;
  form.value?.querySelector('input')?.focus();
}
</script>

<template>
  <form
    ref="form"
    :aria-label="text('tools.link_card')"
    class="floating flex w-80 max-w-full flex-col gap-3 p-4"
    novalidate
    @submit.prevent="insert"
  >
    <h2 class="text-title">{{ text('tools.link_card') }}</h2>
    <UFormField :label="text('link.address')" :error="isWrong && text('link.invalid')">
      <UInput
        v-model="address"
        type="url"
        inputmode="url"
        autocomplete="off"
        :placeholder="text('link.example')"
        class="w-full"
      />
    </UFormField>
    <div><UButton type="submit" :label="text('insert.confirm')" /></div>
  </form>
</template>
