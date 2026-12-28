import type * as textFormat from '@zukumi/model/text';
import { loadEngineParts } from '../board/engine-parts';
import type * as insertionTools from './insertion-tools';

export type InsertionTools = typeof insertionTools;

export const loadTextFormat = (): Promise<typeof textFormat> => import('@zukumi/model/text');
export async function loadInsertionTools(): Promise<InsertionTools> {
  const [tools] = await Promise.all([import('./insertion-tools'), loadEngineParts()]);
  return tools;
}

/**
 * For the panels: they only appear together with what they need, so that whoever types right after
 * inserting writes into the new object.
 */
export async function withInsertionTools<Part>(load: () => Promise<Part>): Promise<Part> {
  const [part] = await Promise.all([load(), loadInsertionTools(), loadTextFormat()]);
  return part;
}
