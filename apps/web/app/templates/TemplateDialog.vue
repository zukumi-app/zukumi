<script setup lang="ts">
import DialogFrame from '~/look/DialogFrame.vue';
import { isGuest, type Language } from '@zukumi/model';
import type { OwnTemplate } from '@zukumi/model/service';
import { currentMe } from '~/session/session';
import { languages } from '~~/i18n/languages';
import TemplateCard from './TemplateCard.vue';
import TemplatePreview from './TemplatePreview.vue';
import { deleteTemplate, loadOwnTemplates, loadTemplates } from './routes';
import { chooseTemplates, groupsOf, idOf, type Group, type OfferedTemplate } from './template-list';
import { useTemplateProblem } from './use-template-problem';

/**
 * Offers prepared contents, shows the chosen one and hands it over. Stays open until that has
 * worked.
 */
const { use } = defineProps<{ use: (template: OfferedTemplate) => Promise<void> }>();
const emit = defineEmits<{ close: [] }>();

const text = useText();
const explain = useTemplateProblem();
const { locale } = useI18n();

const templates = shallowRef<readonly OfferedTemplate[] | null>(null);
/** Whether some could not be loaded, although others are there. */
const isPartial = shallowRef(false);
const problem = shallowRef('');
const search = shallowRef('');
const group = shallowRef<Group | null>(null);
const isBusy = shallowRef(false);

/** Asks once more, because nobody can undo it. */
const doomed = shallowRef<OwnTemplate | null>(null);

/** Guests neither save templates nor see those of others. */
const hasOwn = currentMe.value !== null && !isGuest(currentMe.value.role);
const language = computed(
  (): Language => languages.find(({ code }) => code === locale.value)?.code ?? 'en',
);
const choices = computed(() => [null, ...groupsOf(templates.value ?? [], hasOwn)]);
const found = computed(() => chooseTemplates(templates.value ?? [], search.value, group.value));
const count = computed(() => found.value.reduce((sum, each) => sum + each.templates.length, 0));

/** The one that is shown in place of the list. */
const chosen = shallowRef<OfferedTemplate | null>(null);
const list = useTemplateRef<HTMLElement>('list');

/** The list is still there, so the way back leads to the same place in it. */
async function showList(): Promise<void> {
  const id = chosen.value === null ? '' : idOf(chosen.value);
  chosen.value = null;
  await nextTick();
  list.value?.querySelector<HTMLElement>(`[data-template="${id}"] button`)?.focus();
}

async function attempt(action: () => Promise<void>): Promise<void> {
  if (isBusy.value) return;
  isBusy.value = true;
  problem.value = '';
  try {
    await action();
  } catch (error) {
    problem.value = explain(error);
  } finally {
    isBusy.value = false;
  }
}

function load(): Promise<void> {
  return attempt(async () => {
    const answers = await Promise.allSettled([
      hasOwn ? loadOwnTemplates() : [],
      loadTemplates(language.value),
    ]);
    const failure = answers.find((answer) => answer.status === 'rejected');
    const loaded = answers.flatMap((answer): readonly OfferedTemplate[] =>
      answer.status === 'fulfilled' ? answer.value : [],
    );
    isPartial.value = failure !== undefined;
    if (loaded.length > 0 || failure === undefined) templates.value = loaded;
    if (failure !== undefined) throw failure.reason;
  });
}

/** Until its contents are on the board. */
const using = shallowRef<OfferedTemplate | null>(null);

function useChosen(template: OfferedTemplate): Promise<void> {
  return attempt(async () => {
    using.value = template;
    try {
      await use(template);
    } finally {
      using.value = null;
    }
  });
}

function remove(template: OwnTemplate): Promise<void> {
  return attempt(async () => {
    await deleteTemplate(template.id);
    templates.value = (templates.value ?? []).filter((each) => each !== template);
    doomed.value = null;
  });
}

void load();
</script>

<template>
  <DialogFrame :title="text('templates.title')" is-wide @close="emit('close')">
    <div class="flex flex-col gap-6">
      <div v-if="problem" role="alert" class="flex flex-col items-start gap-3">
        <p>{{ problem }}</p>
        <UButton
          v-if="templates === null || isPartial"
          color="neutral"
          variant="outline"
          :label="text('common.retry')"
          @click="load"
        />
      </div>
      <p v-else-if="templates === null" role="status" class="late text-ink-soft">
        {{ text('templates.loading') }}
      </p>
      <TemplatePreview
        v-if="chosen !== null"
        :template="chosen"
        :language="language"
        :is-busy="isBusy"
        @use="useChosen(chosen)"
        @back="showList"
      />
      <div
        v-if="templates !== null"
        v-show="chosen === null"
        ref="list"
        class="flex flex-col gap-6"
      >
        <UInput
          v-model="search"
          type="search"
          autofocus
          :placeholder="text('templates.search')"
          :aria-label="text('templates.search')"
        />
        <div role="group" :aria-label="text('templates.categories')" class="flex flex-wrap gap-2">
          <UButton
            v-for="name in choices"
            :key="name ?? 'all'"
            color="neutral"
            variant="outline"
            class="aria-pressed:bg-active aria-pressed:text-on-active"
            :label="text(`templates.category.${name ?? 'all'}`)"
            :aria-pressed="name === group"
            @click="group = name"
          />
        </div>
        <p
          v-if="count > 0 || !isPartial"
          role="status"
          :class="count === 0 ? 'text-ink-soft' : 'sr-only'"
        >
          {{
            count === 0
              ? text(group === 'own' && search === '' ? 'templates.noneSaved' : 'templates.nothing')
              : text('templates.found', { count })
          }}
        </p>
        <section
          v-for="part in found"
          :key="part.group"
          class="part flex flex-col gap-3"
          :aria-labelledby="`templates-${part.group}`"
        >
          <h3 :id="`templates-${part.group}`" class="text-label">
            {{ text(`templates.category.${part.group}`) }}
          </h3>
          <ul class="cards">
            <li
              v-for="template in part.templates"
              :key="idOf(template)"
              class="flex flex-col gap-2"
              :data-template="idOf(template)"
            >
              <TemplateCard :template="template" class="flex-1" @choose="chosen = template" />
              <template v-if="'id' in template && template.mayDelete">
                <div v-if="doomed === template" role="alert" class="flex flex-col gap-2">
                  <p class="text-small">
                    {{ text('templates.deleteAsk', { name: template.name }) }}
                  </p>
                  <div class="flex flex-wrap gap-2">
                    <UButton
                      color="error"
                      :label="text('templates.deleteNow')"
                      :disabled="isBusy"
                      @click="remove(template)"
                    />
                    <UButton
                      color="neutral"
                      variant="outline"
                      :label="text('common.cancel')"
                      @click="doomed = null"
                    />
                  </div>
                </div>
                <UButton
                  v-else
                  color="neutral"
                  variant="ghost"
                  class="self-start"
                  :label="text('templates.delete')"
                  :aria-label="text('templates.deleteNamed', { name: template.name })"
                  @click="doomed = template"
                />
              </template>
            </li>
          </ul>
        </section>
      </div>
    </div>
    <template #footer>
      <p role="status">
        <span v-if="using" class="late">{{ text('templates.using', { name: using.name }) }}</span>
      </p>
    </template>
  </DialogFrame>
</template>

<style scoped>
/* Parts far below cost nothing until somebody scrolls there. */
.part {
  content-visibility: auto;
  contain-intrinsic-size: auto 20rem;
}

.cards {
  display: grid;
  gap: var(--zk-spacing-5);
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 250px), 1fr));
}
</style>
