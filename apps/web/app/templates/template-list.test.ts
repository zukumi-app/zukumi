import { templateKeys, type OwnTemplate, type Template } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { chooseTemplates } from './template-list';

const names: Partial<Record<Template['key'], string>> = {
  retrospective: 'Rückblick im Team',
  decision: 'Entscheidung vorbereiten',
  quarter: 'Quartalsplan',
};
const templates = templateKeys.map((key): Template => ({
  key,
  name: names[key] ?? key,
  purpose: key === 'quarter' ? 'Ziele vereinbaren' : '',
  minutes: { from: 15, to: 30 },
  people: { from: 2, to: 8 },
  activities: key === 'ideas' ? ['open', 'hidden'] : ['open', 'vote'],
  objects: [],
}));

const own: OwnTemplate = {
  id: 'own',
  name: 'Rückblick der Werkstatt',
  audience: { type: 'personal' },
  mayDelete: true,
  objects: [],
};

it.each([
  ['', null, templateKeys.length + 1],
  ['', 'own', 1],
  ['', 'team', 2],
  ['ruckblick', null, 2],
] as const)(
  'BRD-06 AK3: with a saved template and "%s" searched in %s should find %i',
  (search, category, count) => {
    expect(chooseTemplates([own, ...templates], search, category)).toHaveLength(count);
  },
);

it.each([
  ['', null, templateKeys.length],
  ['', 'team', 2],
  ['ruckblick', null, 1],
  ['ziele', null, 1],
  ['ziele', 'team', 0],
] as const)('BRD-06: with "%s" searched in %s should find %i', (search, category, count) => {
  expect(chooseTemplates(templates, search, category)).toHaveLength(count);
});
