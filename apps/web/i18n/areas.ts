/**
 * Every language has one file, whose first level are these areas. The first two are there from the
 * start, everything else is loaded together with the page or the part of a page that needs it.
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
/** Longer than all others together and with lists in it, so the help loads it by itself. */
export const helpArea = 'help';
