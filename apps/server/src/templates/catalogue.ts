import type { TemplatePlan } from './plan.ts';
import { ideas } from './plans/ideas.ts';
import { meetings } from './plans/meetings.ts';
import { personal } from './plans/personal.ts';
import { planning } from './plans/planning.ts';
import { processes } from './plans/processes.ts';
import { product } from './plans/product.ts';
import { retrospectives } from './plans/retrospectives.ts';
import { strategy } from './plans/strategy.ts';
import { teaching } from './plans/teaching.ts';
import { team } from './plans/team.ts';

const plans = {
  ...retrospectives,
  ...ideas,
  ...planning,
  ...meetings,
  ...processes,
  ...team,
  ...product,
  ...strategy,
  ...personal,
  ...teaching,
};
export type TemplateKey = keyof typeof plans;

/** How each template is laid out. What it says is in the content, one file per language. */
export const catalogue: Readonly<Record<TemplateKey, TemplatePlan>> = plans;

export function isTemplateKey(key: string): key is TemplateKey {
  return Object.hasOwn(plans, key);
}

/** In the order in which they are offered within their groups. */
export const templateKeys: readonly TemplateKey[] = Object.keys(plans).filter(isTemplateKey);
