import type { TextProps } from '@zukumi/model';
import type { InjectionKey } from 'vue';

export type ProgramLanguage = Exclude<TextProps['language'], 'auto'>;

/** What a plugin takes the program in this object for, null as long as it has not said so. */
export const recognizedLanguage: InjectionKey<(object: string) => ProgramLanguage | null> =
  Symbol('recognized language');
