import type { PluginName } from '@zukumi/model/service';
import { currentMe } from './session';

/** Whether the administration has switched it on for everybody. Follows a change while a board is open. */
export function isPluginOn(name: PluginName): boolean {
  return currentMe.value?.plugins.includes(name) ?? false;
}
