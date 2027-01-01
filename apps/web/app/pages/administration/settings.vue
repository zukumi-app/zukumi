<script setup lang="ts">
import { languages } from '@zukumi/model';
import {
  linkRightSchema,
  type Organization,
  type OrganizationPatch,
  type SettingName,
} from '@zukumi/model/service';
import { describeLanguage } from '~~/i18n/languages';
import OrganizationUsage from '~/administration/OrganizationUsage.vue';
import NumberField from '~/administration/NumberField.vue';
import {
  changeOrganization,
  countAccountsOutside,
  loadOrganization,
} from '~/administration/routes';
import {
  carryOver,
  changedSettings,
  draftOf,
  enteredSince,
  readDraft,
  type SettingsDraft,
} from '~/administration/settings-draft';
import { useAdministrationProblem } from '~/administration/use-administration-problem';
import { failureCode } from '~/api/request';
import LoadProblem from '~/look/LoadProblem.vue';
import { showNotice } from '~/notice/notices';
import { showOrganization } from '~/session/session';

defineOptions({ name: 'SettingsPage' });

definePageMeta({ areas: ['administration', 'sharing'] });

const text = useText();
const problemText = useAdministrationProblem();

const saved = shallowRef<Organization | null>(null);
const draft = ref<SettingsDraft | null>(null);
const problem = shallowRef<unknown>(null);
const invalid = shallowRef<readonly SettingName[]>([]);
const isSaving = shallowRef(false);
/** Accounts the entered list leaves outside, as soon as somebody wants to save it. */
const outside = shallowRef<{ domains: string; count: number } | null>(null);
const warned = computed(() =>
  outside.value !== null && outside.value.domains === draft.value?.allowedDomains
    ? outside.value.count
    : 0,
);
const form = useTemplateRef<HTMLFormElement>('form');

const changes = computed(() =>
  saved.value === null || draft.value === null ? [] : changedSettings(saved.value, draft.value),
);
const languageItems = languages.map((code) => ({
  value: code,
  label: describeLanguage(code).name,
}));
const rightItems = computed(() =>
  linkRightSchema.options.map((value) => ({ value, label: text(`share.rights.${value}`) })),
);

async function load(): Promise<void> {
  problem.value = null;
  try {
    show(await loadOrganization());
  } catch (error) {
    problem.value = error;
  }
}

function show(organization: Organization): void {
  saved.value = organization;
  draft.value = draftOf(organization);
  invalid.value = [];
  outside.value = null;
}

function discard(): void {
  if (saved.value !== null) show(saved.value);
  problem.value = null;
}

async function save(): Promise<void> {
  if (saved.value === null || draft.value === null || isSaving.value) return;
  problem.value = null;
  const result = readDraft(saved.value, draft.value);
  invalid.value = result.type === 'invalid' ? result.settings : [];
  if (result.type === 'invalid') {
    await nextTick();
    form.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    return;
  }
  await send(result.patch, saved.value, { ...draft.value });
}

/** Answers whether accounts would be left outside, which the person has to know first. */
async function hasToWarn(
  domains: string[] | undefined,
  { allowedDomains }: SettingsDraft,
): Promise<boolean> {
  if (warned.value !== 0 || domains === undefined) return false;
  const count = await countAccountsOutside(domains);
  outside.value = { domains: allowedDomains, count };
  return count > 0;
}

async function send(
  patch: OrganizationPatch,
  base: Organization,
  sent: SettingsDraft,
): Promise<void> {
  isSaving.value = true;
  try {
    if (await hasToWarn(patch.allowedDomains, sent)) return;
    const changed = await changeOrganization(patch, base.version);
    const entered = draft.value ?? sent;
    show(changed);
    draft.value = enteredSince(sent, entered, changed);
    showOrganization({ name: changed.name, defaultLanguage: changed.defaultLanguage });
    showNotice({ text: text('administration.settings.saved') });
  } catch (error) {
    problem.value = error;
    if (failureCode(error) === 'version_mismatch') await catchUp(base);
  } finally {
    isSaving.value = false;
  }
}

async function catchUp(base: Organization): Promise<void> {
  try {
    const latest = await loadOrganization();
    draft.value = carryOver(base, draft.value ?? draftOf(base), latest);
    saved.value = latest;
  } catch (error) {
    problem.value = error;
  }
}

void load();
</script>

<template>
  <section class="flex flex-col gap-6" aria-labelledby="settings">
    <h2 id="settings" class="text-title">{{ text('administration.pages.settings') }}</h2>

    <form v-if="draft" ref="form" class="flex flex-col gap-10" novalidate @submit.prevent="save">
      <fieldset class="flex max-w-xl flex-col gap-6">
        <legend class="mb-4 text-label">
          {{ text('administration.settings.groups.general') }}
        </legend>
        <UFormField
          :label="text('administration.settings.name.label')"
          :description="text('administration.settings.name.hint')"
          :error="invalid.includes('name') && text('administration.settings.invalidName')"
        >
          <UInput v-model="draft.name" class="w-full" />
        </UFormField>
        <UFormField
          :label="text('administration.settings.defaultLanguage.label')"
          :description="text('administration.settings.defaultLanguage.hint')"
        >
          <USelect v-model="draft.defaultLanguage" :items="languageItems" class="w-full" />
        </UFormField>
        <USwitch
          v-model="draft.allowsHidingPointer"
          :ui="{ label: 'min-h-0 pointer-coarse:min-h-0' }"
          :label="text('administration.settings.allowsHidingPointer.label')"
          :description="text('administration.settings.allowsHidingPointer.hint')"
        />
      </fieldset>

      <fieldset class="flex max-w-xl flex-col gap-6">
        <legend class="mb-4 text-label">{{ text('administration.settings.groups.access') }}</legend>
        <USwitch
          v-model="draft.allowsGuests"
          :ui="{ label: 'min-h-0 pointer-coarse:min-h-0' }"
          :label="text('administration.settings.allowsGuests.label')"
          :description="text('administration.settings.allowsGuests.hint')"
        />
        <UFormField
          :label="text('administration.settings.highestLinkRight.label')"
          :description="text('administration.settings.highestLinkRight.hint')"
        >
          <USelect v-model="draft.highestLinkRight" :items="rightItems" class="w-full" />
        </UFormField>
        <NumberField
          v-model="draft.longestLinkDays"
          setting="longestLinkDays"
          :is-invalid="invalid.includes('longestLinkDays')"
        />
        <p v-if="saved && saved.longerLinks > 0" class="-mt-4 text-small">
          {{ text('administration.settings.longerLinks', { count: saved.longerLinks }) }}
        </p>
        <UFormField
          :label="text('administration.settings.allowedDomains.label')"
          :description="text('administration.settings.allowedDomains.hint')"
          :error="
            invalid.includes('allowedDomains') && text('administration.settings.invalidDomains')
          "
        >
          <UTextarea v-model="draft.allowedDomains" :rows="3" class="w-full" />
        </UFormField>
      </fieldset>

      <fieldset class="flex max-w-xl flex-col gap-6">
        <legend class="mb-4 text-label">
          {{ text('administration.settings.groups.retention') }}
        </legend>
        <NumberField
          v-for="setting in [
            'retention.trashDays',
            'retention.deletedObjectDays',
            'retention.automaticVersionDays',
          ] as const"
          :key="setting"
          v-model="draft[setting]"
          :setting="setting"
          :is-invalid="invalid.includes(setting)"
        />
      </fieldset>

      <fieldset class="flex max-w-xl flex-col gap-6">
        <legend class="mb-4 text-label">{{ text('administration.settings.groups.quotas') }}</legend>
        <OrganizationUsage />
        <NumberField
          v-for="setting in [
            'quotas.boardObjects',
            'quotas.boardMegabytes',
            'quotas.organizationMegabytes',
          ] as const"
          :key="setting"
          v-model="draft[setting]"
          :setting="setting"
          :is-invalid="invalid.includes(setting)"
        />
      </fieldset>

      <div class="flex flex-col gap-3 border-t border-line pt-6">
        <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
        <p v-if="warned > 0" role="alert">
          {{ text('administration.settings.outside', { count: warned }) }}
        </p>
        <p role="status" class="text-small text-ink-soft empty:sr-only">
          {{
            changes.length > 0
              ? text('administration.settings.changed', { count: changes.length })
              : ''
          }}
        </p>
        <div class="flex flex-wrap gap-2">
          <UButton
            type="submit"
            :label="
              text(
                warned > 0 ? 'administration.settings.saveAnyway' : 'administration.settings.save',
              )
            "
          />
          <UButton
            v-if="changes.length > 0"
            color="neutral"
            variant="outline"
            :label="text('administration.settings.discard')"
            @click="discard"
          />
        </div>
      </div>
    </form>
    <LoadProblem
      v-else-if="problem"
      :title="text('administration.settings.failed')"
      :reason="problemText(problem)"
      @retry="load"
    />
    <p v-else role="status" class="late text-ink-soft">
      {{ text('administration.settings.loading') }}
    </p>
  </section>
</template>
