import { isReadText, type BoardObject, type ObjectOf, type TextProps } from '@zukumi/model';
import { pluginNames, type PluginName } from '@zukumi/model/service';
import { sharedValue } from './properties';

export type DocumentForm = Exclude<TextProps['readAs'], 'plain'>;

/** Whether the signs in it have a meaning right now. A document keeps its form while the plugin is off. */
export function hasReadSigns(
  object: BoardObject,
  isOn: (plugin: PluginName) => boolean,
): object is ObjectOf<'text'> & BoardObject {
  return isReadText(object) && isOn(object.props.readAs);
}

/**
 * What people can choose for these documents, none if there is no choice or one of them is a mere text
 * field. A form whose plugin is off only shows where all of them have it.
 */
export function formsFor(
  texts: readonly ObjectOf<'text'>[],
  isOn: (plugin: PluginName) => boolean,
): readonly DocumentForm[] {
  if (texts.some(({ props }) => props.readAs === 'plain')) return [];
  const shared = sharedValue(texts, 'readAs');
  const others = pluginNames.filter((name) => isOn(name) || name === shared);
  return others.length === 0 && shared === 'text' ? [] : ['text', ...others];
}
