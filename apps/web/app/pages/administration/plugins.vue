<script setup lang="ts">
import { pluginNames } from '@zukumi/model/service';
import PluginCard from '~/administration/PluginCard.vue';
import { useAdministrationProblem } from '~/administration/use-administration-problem';
import { usePlugins } from '~/administration/use-plugins';
import LoadProblem from '~/look/LoadProblem.vue';

defineOptions({ name: 'PluginsPage' });

definePageMeta({ areas: ['administration'] });

const text = useText();
const problemText = useAdministrationProblem();
const { isLoaded, problem, saving, isOn, load, choose } = usePlugins();

void load();
</script>

<template>
  <section class="flex flex-col gap-6" aria-labelledby="plugins">
    <div class="flex max-w-xl flex-col gap-2">
      <h2 id="plugins" class="text-title">{{ text('administration.pages.plugins') }}</h2>
      <p class="text-ink-soft">{{ text('administration.plugins.hint') }}</p>
    </div>

    <template v-if="isLoaded">
      <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
      <ul class="grid gap-4 sm:grid-cols-2">
        <PluginCard
          v-for="plugin in pluginNames"
          :key="plugin"
          :plugin="plugin"
          :is-on="isOn(plugin)"
          :is-saving="saving === plugin"
          @choose="choose(plugin, $event)"
        />
      </ul>
    </template>
    <LoadProblem
      v-else-if="problem"
      :title="text('administration.plugins.failed')"
      :reason="problemText(problem)"
      @retry="load"
    />
    <p v-else role="status" class="late text-ink-soft">
      {{ text('administration.plugins.loading') }}
    </p>
  </section>
</template>
