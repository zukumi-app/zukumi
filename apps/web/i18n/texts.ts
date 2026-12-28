import type source from './locales/en.json';
import type { helpArea } from './areas';

type Source = typeof source;

/** Everything the source language says, one table after the other. */
export type SourceTables = Source[Exclude<keyof Source, typeof helpArea>];
export type HelpTexts = Source[typeof helpArea];
