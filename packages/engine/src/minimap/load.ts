import type * as overview from '../board/overview.ts';

/** The map of the whole board. Most people open it later or never. */
export const loadMinimap = (): Promise<typeof overview> => import('../board/overview.ts');
