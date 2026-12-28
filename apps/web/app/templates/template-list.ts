import type { OwnTemplate, Template, TemplateKey } from '@zukumi/model/service';
import { findItems } from '../palette/find-items';

/** Built in or saved from a board. */
export type OfferedTemplate = Template | OwnTemplate;

export const categories = ['own', 'team', 'ideas', 'planning'] as const;
export type Category = (typeof categories)[number];

export const categoryOf: Readonly<Record<TemplateKey, Exclude<Category, 'own'>>> = {
  retrospective: 'team',
  introductions: 'team',
  ideas: 'ideas',
  decision: 'ideas',
  journey: 'planning',
  process: 'planning',
  quarter: 'planning',
};

export function idOf(template: OfferedTemplate): string {
  return 'key' in template ? template.key : template.id;
}

/** Templates of a category with every word of the search in their name or their purpose. */
export function chooseTemplates(
  templates: readonly OfferedTemplate[],
  search: string,
  category: Category | null,
): OfferedTemplate[] {
  const items = templates
    .filter(
      (template) =>
        category === null || category === ('key' in template ? categoryOf[template.key] : 'own'),
    )
    .map((template) => ({
      id: idOf(template),
      label: template.name,
      words: 'purpose' in template ? template.purpose : '',
      template,
    }));
  return findItems(search, items, []).map(({ template }) => template);
}
