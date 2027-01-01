import type { TextProps } from '@zukumi/model';
import { readers } from '@zukumi/plugins';
import type { Handlers } from './protocol';

export interface TextToRead extends Readonly<Pick<TextProps, 'language'>> {
  readonly readAs: keyof typeof readers;
  readonly text: string;
}

export interface PluginJobs {
  readonly read: {
    /** Several at once, because every job starts a worker. */
    readonly takes: readonly TextToRead[];
    readonly takesItem: never;
    /** The blocks of each as JSON, so that the page knows how long it is before it reads any of it. */
    readonly gives: readonly string[];
    readonly givesItem: never;
  };
}

export const pluginHandlers: Handlers<PluginJobs> = {
  read: ({ content }, report) => ({
    content: content.map(({ readAs, language, text }, index) => {
      // Whoever waits knows from this which text keeps the worker busy.
      report(index / content.length);
      return JSON.stringify(readers[readAs](text, language));
    }),
    items: [],
  }),
};
