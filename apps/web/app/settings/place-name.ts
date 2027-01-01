import type { Section, SettingKey } from '@zukumi/model/service';
import type { SettingsPlace } from './my-space';
import { isSection } from './setting-list';

/** The text that names a setting or a group of them. */
export function nameKeyOf(
  place: SettingsPlace,
): `mySpace.section.${Section}` | `settings.${SettingKey}.label` {
  return isSection(place) ? `mySpace.section.${place}` : `settings.${place}.label`;
}
