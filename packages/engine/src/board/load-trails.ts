import type * as trails from './trails.ts';

/** What people draw with the laser pointer. Most boards never see one. */
export function loadTrails(): Promise<typeof trails> {
  return import('./trails.ts');
}
