import { z } from 'zod';

/** Everything that comes with Zukumi and that the administration can switch on. */
export const pluginNames = ['markdown', 'code'] as const;
const pluginNameSchema = z.enum(pluginNames);
export type PluginName = (typeof pluginNames)[number];

/** Leaves out what this version no longer brings along. */
export function knownPlugins(stored: readonly string[]): PluginName[] {
  return stored.flatMap((name) => pluginNameSchema.safeParse(name).data ?? []);
}

const settingOf = <Name extends PluginName>(name: Name) => `plugins.${name}` as const;
export const pluginSettingNames = pluginNames.map(settingOf);
export type PluginSettingName = (typeof pluginSettingNames)[number];

/** Whether each of them is on, for everybody. */
export const pluginSettingsSchema = z.record(pluginNameSchema, z.boolean());
export type PluginSettings = z.infer<typeof pluginSettingsSchema>;
export const pluginSettingsPatchSchema = z.partialRecord(pluginNameSchema, z.boolean());
