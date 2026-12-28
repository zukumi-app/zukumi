import type { Preferences } from '@zukumi/model/service';

const classes = [
  ['largerText', 'larger-text'],
  ['strongerContrast', 'stronger-contrast'],
  ['largerTargets', 'larger-targets'],
] as const;

type Look = Pick<Preferences, (typeof classes)[number][0]>;

/** Classes of the page for what the person has switched on. Nobody signed in means none. */
export function lookOfPage(chosen: Look | undefined): string {
  if (chosen === undefined) return '';
  return classes.flatMap(([setting, name]) => (chosen[setting] ? [name] : [])).join(' ');
}
