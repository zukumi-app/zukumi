import type { BoardObject, Id, Language } from '@zukumi/model';
import { agendaSchema, type TemplateOffer } from '@zukumi/model/service';
import { z } from 'zod';
import { readContent } from '../content.ts';
import { arrange } from './arrange.ts';
import { catalogue, type TemplateKey } from './catalogue.ts';
import { Layout } from './layout.ts';
import type { TemplatePlan } from './plan.ts';
import type { TemplateContent } from './template-content.ts';

const textsSchema = z.strictObject({
  name: z.string().min(1),
  purpose: z.string().min(1),
  /** Other names people may search for. */
  words: z.string().min(1),
  /** By the keys the plan uses. */
  texts: z.record(z.string(), z.string().min(1)),
});
const contentSchema = z.record(z.string(), textsSchema);
type Texts = z.infer<typeof textsSchema>;

export interface BuiltTemplate extends Omit<TemplateOffer, 'picture'>, TemplateContent {
  /** The frame that stands for all of it in the list. */
  readonly cover: Id;
}

/** What all templates say in a language, in English where nobody has translated it. */
export function readTemplateTexts(language: Language): Readonly<Record<string, Texts>> {
  const inLanguage = (each: Language): Readonly<Record<string, Texts>> =>
    contentSchema.parse(readContent(each, 'templates'));
  return { ...inLanguage('en'), ...inLanguage(language) };
}

/** Fails if a text is missing or not used, or if a part is invalid. */
export function buildTemplate(
  key: TemplateKey,
  language: Language,
  all = readTemplateTexts(language),
): BuiltTemplate {
  const content = all[key];
  if (content === undefined) throw new Error(`There are no texts for "${key}"`);
  const { name, purpose, words, texts } = content;
  const { group, minutes, people } = catalogue[key];
  return { key, group, name, purpose, words, minutes, people, ...buildPlan(catalogue[key], texts) };
}

/** Objects and steps of a plan with these texts. */
export function buildPlan(
  plan: TemplatePlan,
  texts: Texts['texts'],
): { objects: readonly BoardObject[]; cover: Id } & Pick<TemplateContent, 'steps'> {
  const layout = new Layout(texts);
  const frames = arrange(layout, plan);
  const unused = Object.keys(texts).filter((text) => !layout.usedTexts.has(text));
  if (unused.length > 0) throw new Error(`Texts without a place: ${unused.join(', ')}`);
  const { steps } = agendaSchema.parse({ steps: layout.steps });
  const cover = frames.get(plan.cover ?? plan.frames[0]?.name ?? '');
  if (cover === undefined) throw new Error('No frame stands for the template');
  return { objects: layout.objects, steps, cover };
}
