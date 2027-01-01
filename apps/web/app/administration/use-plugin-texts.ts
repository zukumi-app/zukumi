import type { PluginName } from '@zukumi/model/service';
import { catalog } from '@zukumi/plugins/catalog';

type Text = Readonly<{ en: string } & Partial<Record<string, string>>>;

export interface PluginTexts {
  readonly name: string;
  /** What it does, in one sentence. */
  readonly description: string;
  /** What it gets to see, and for whom it is there. */
  readonly reach: string;
}

/** The folder of a plugin brings its texts along, in English at least. */
export function usePluginTexts(): (plugin: PluginName) => PluginTexts {
  const { locale } = useI18n();
  const inLanguage = (text: Text): string => text[locale.value] ?? text.en;
  return (plugin) => {
    const { name, description, reach } = catalog[plugin];
    return {
      name: inLanguage(name),
      description: inLanguage(description),
      reach: inLanguage(reach),
    };
  };
}
