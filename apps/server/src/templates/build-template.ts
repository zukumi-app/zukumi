import {
  agendaSchema,
  boardObjectSchema,
  type Language,
  type Template,
  type TemplateKey,
} from '@zukumi/model';
import { z } from 'zod';
import { readContent } from '../content.ts';
import { catalogue } from './catalogue.ts';
import { Layout } from './layout.ts';
import type { TemplateContent } from './template-insertion.ts';

const contentSchema = z.strictObject({
  name: z.string().min(1),
  purpose: z.string().min(1),
  /** By the keys the layout uses. */
  texts: z.record(z.string(), z.string().min(1)),
});

export type BuiltTemplate = Omit<Template, 'activities'> & TemplateContent;

/** Fails if a text is missing or not used, or if a part is invalid. */
export function buildTemplate(key: TemplateKey, language: Language): BuiltTemplate {
  const { name, purpose, texts } = contentSchema.parse(readContent(language, `templates/${key}`));
  const definition = catalogue[key];
  const layout = new Layout(texts);
  definition.build(layout);
  const unused = Object.keys(texts).filter((text) => !layout.usedTexts.has(text));
  if (unused.length > 0) throw new Error(`Texts without a place: ${unused.join(', ')}`);
  const objects = layout.objects.map((object) =>
    boardObjectSchema.parse({ ...object, createdSeq: 0, changedSeqs: {} }),
  );
  const { steps } = agendaSchema.parse({ steps: layout.steps });
  const { minutes, people } = definition;
  return { key, name, purpose, minutes, people, objects, steps };
}
