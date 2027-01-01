import type { PluginName } from '@zukumi/model/service';
// As files of their own, because the content policy allows no pictures within the code.
import code from '@zukumi/plugins/code/preview.svg?no-inline';
import markdown from '@zukumi/plugins/markdown/preview.svg?no-inline';

export const pluginPictures: Readonly<Record<PluginName, string>> = {
  markdown,
  code,
};
