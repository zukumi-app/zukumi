import type { Organization, PluginName } from '@zukumi/model/service';
import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import { failureCode } from '~/api/request';
import { refreshSession } from '~/session/session';
import { changeOrganization, loadOrganization } from './routes';

export interface Plugins {
  readonly isLoaded: ComputedRef<boolean>;
  readonly problem: ShallowRef<unknown>;
  readonly saving: ShallowRef<PluginName | null>;
  readonly isOn: (plugin: PluginName) => boolean;
  readonly load: () => Promise<void>;
  readonly choose: (plugin: PluginName, isOn: boolean) => Promise<void>;
}

/** Which plugins are on for everybody. A choice counts at once. */
export function usePlugins(): Plugins {
  const organization = shallowRef<Organization | null>(null);
  const problem = shallowRef<unknown>(null);
  const saving = shallowRef<PluginName | null>(null);

  async function load(): Promise<void> {
    problem.value = null;
    try {
      organization.value = await loadOrganization();
    } catch (error) {
      problem.value = error;
    }
  }

  async function choose(plugin: PluginName, isOn: boolean): Promise<void> {
    if (organization.value === null || saving.value !== null) return;
    problem.value = null;
    saving.value = plugin;
    try {
      organization.value = await send(organization.value, plugin, isOn);
      await refreshSession();
    } catch (error) {
      problem.value = error;
    } finally {
      saving.value = null;
    }
  }

  return {
    isLoaded: computed(() => organization.value !== null),
    problem,
    saving,
    isOn: (plugin) => organization.value?.plugins[plugin] ?? false,
    load,
    choose,
  };
}

/** Somebody else may have changed another setting meanwhile, which this one does not touch. */
async function send(
  { version }: Organization,
  plugin: PluginName,
  isOn: boolean,
): Promise<Organization> {
  const patch = { plugins: { [plugin]: isOn } };
  try {
    return await changeOrganization(patch, version);
  } catch (error) {
    if (failureCode(error) !== 'version_mismatch') throw error;
    return changeOrganization(patch, (await loadOrganization()).version);
  }
}
