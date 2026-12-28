<script setup lang="ts">
import { fillLevel, type OrganizationUsage } from '@zukumi/model/service';
import { loadOrganizationUsage } from './routes';

/** How much of the room for images the whole organisation uses. */
const text = useText();
const formats = useFormats();
const usage = shallowRef<OrganizationUsage | null>(null);
const hasFailed = shallowRef(false);

const level = computed(() => (usage.value === null ? 'free' : fillLevel(usage.value.megabytes)));
const share = computed(() => {
  if (usage.value === null) return '';
  const { used, limit } = usage.value.megabytes;
  const numbers = new Intl.NumberFormat(formats.value, { maximumFractionDigits: 0 });
  return text('administration.usage.share', {
    used: numbers.format(used),
    limit: numbers.format(limit),
  });
});

async function load(): Promise<void> {
  try {
    usage.value = await loadOrganizationUsage();
  } catch {
    // The settings work without it, so the line only says that it is missing.
    hasFailed.value = true;
  }
}

void load();
</script>

<template>
  <div class="text-small text-ink-soft">
    <p v-if="hasFailed">{{ text('administration.usage.failed') }}</p>
    <template v-else-if="usage">
      <p>{{ share }}</p>
      <p v-if="level !== 'free'" class="text-danger">
        {{ text(`administration.usage.${level}`) }}
      </p>
    </template>
  </div>
</template>
