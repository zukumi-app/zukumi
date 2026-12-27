/**
 * Every language has one table per area. The first two are there from the start, everything else is
 * loaded together with the page or the part of a page that needs it.
 */
export const startAreas = ['common', 'overview'] as const;
export const laterAreas = [
  'account',
  'administration',
  'board',
  'boardParts',
  'boards',
  'comments',
  'exporting',
  'figures',
  'formatting',
  'hiding',
  'history',
  'joining',
  'notes',
  'notifications',
  'objects',
  'privacy',
  'rounds',
  'search',
  'settings',
  'sharing',
  'signIn',
  'stickers',
  'teams',
  'templates',
  'turns',
  'workshop',
] as const;
export type LaterArea = (typeof laterAreas)[number];
