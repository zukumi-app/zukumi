<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';

/** Creates a team and leads to it. */
const withTexts = useAreaLoader();
const TeamForm = defineAsyncComponent(withTexts(['teams'], () => import('./TeamForm.vue')));

const text = useText();
const isCreating = shallowRef(false);
</script>

<template>
  <UButton
    color="neutral"
    variant="ghost"
    :label="text('overview.newTeam')"
    @click="isCreating = true"
  >
    <template #leading><AppIcon name="add" /></template>
  </UButton>
  <TeamForm
    v-if="isCreating"
    @saved="(saved) => navigateTo(`/teams/${saved.id}`)"
    @close="isCreating = false"
  />
</template>
