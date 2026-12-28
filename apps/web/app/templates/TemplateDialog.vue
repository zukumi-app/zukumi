<script setup lang="ts">
import DialogFrame from '~/look/DialogFrame.vue';
import { isGuest, type Language } from '@zukumi/model';
import type { OwnTemplate } from '@zukumi/model/service';
import { currentMe } from '~/session/session';
import { languages } from '~~/i18n/languages';
import TemplateCard from './TemplateCard.vue';
import { deleteTemplate, loadOwnTemplates, loadTemplates } from './routes';
import {
  categories,
  chooseTemplates,
  idOf,
  type Category,
  type OfferedTemplate,
} from './template-list';
import { useTemplateProblem } from './use-template-problem';

/** Offers prepared contents and hands over the chosen one. Stays open until that has worked. */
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
const category = shallowRef<Category | null>(null);
const isBusy = shallowRef(false);

/** Asks once more, because nobody can undo it. */
const doomed = shallowRef<OwnTemplate | null>(null);

/** Guests neither save templates nor see those of others. */
const hasOwn = currentMe.value !== null && !isGuest(currentMe.value.role);
const choices = [null, ...categories.filter((name) => hasOwn || name !== 'own')];
const found = computed(() => chooseTemplates(templates.value ?? [], search.value, category.value));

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
    const language: Language = languages.find(({ code }) => code === locale.value)?.code ?? 'en';
    const answers = await Promise.allSettled([
      hasOwn ? loadOwnTemplates() : [],
      loadTemplates(language),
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

function choose(template: OfferedTemplate): Promise<void> {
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
      <template v-if="templates !== null">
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
            :aria-pressed="name === category"
            @click="category = name"
          />
        </div>
        <p
          v-if="found.length > 0 || !isPartial"
          role="status"
          :class="found.length === 0 ? 'text-ink-soft' : 'sr-only'"
        >
          {{
            found.length === 0
              ? text(
                  category === 'own' && search === '' ? 'templates.noneSaved' : 'templates.nothing',
                )
              : text('templates.found', { count: found.length })
          }}
        </p>
        <ul class="cards" :aria-label="text('templates.title')">
          <li v-for="template in found" :key="idOf(template)" class="flex flex-col gap-2">
            <TemplateCard
              :template="template"
              :is-disabled="isBusy"
              class="flex-1"
              @choose="choose(template)"
            />
            <template v-if="'id' in template && template.mayDelete">
              <div v-if="doomed === template" role="alert" class="flex flex-col gap-2">
                <p class="text-small">{{ text('templates.deleteAsk', { name: template.name }) }}</p>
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
      </template>
    </div>
    <template #footer>
      <p role="status">
        <span v-if="using" class="late">{{ text('templates.using', { name: using.name }) }}</span>
      </p>
    </template>
  </DialogFrame>
</template>

<style scoped>
.cards {
  display: grid;
  gap: var(--zk-spacing-5);
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 250px), 1fr));
}
</style>
