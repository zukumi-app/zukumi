import { templateGroups, type OwnTemplate, type TemplateOffer } from '@zukumi/model/service';
import { findItems } from '../palette/find-items';

/** Built in or saved from a board. */
export type OfferedTemplate = TemplateOffer | OwnTemplate;

const groups = ['own', ...templateGroups] as const;
export type Group = (typeof groups)[number];

export function idOf(template: OfferedTemplate): string {
  return 'key' in template ? template.key : template.id;
}

function groupOf(template: OfferedTemplate): Group {
  return 'key' in template ? template.group : 'own';
}

/** Groups people can choose from. Their own is always there if they may have templates at all. */
export function groupsOf(templates: readonly OfferedTemplate[], hasOwn: boolean): Group[] {
  const filled = new Set(templates.map(groupOf));
  return groups.filter((group) => filled.has(group) || (group === 'own' && hasOwn));
}

/** Templates with every word of the search, by group. `null` stands for all groups. */
export function chooseTemplates(
  templates: readonly OfferedTemplate[],
  search: string,
  wanted: Group | null,
): { readonly group: Group; readonly templates: readonly OfferedTemplate[] }[] {
  const items = templates.map((template) => ({
    id: idOf(template),
    label: template.name,
    words: 'key' in template ? `${template.purpose} ${template.words}` : '',
    template,
  }));
  const found = findItems(search, items, []).map(({ template }) => template);
  return groups
    .filter((group) => wanted === null || wanted === group)
    .map((group) => ({ group, templates: found.filter((each) => groupOf(each) === group) }))
    .filter((each) => each.templates.length > 0);
}
