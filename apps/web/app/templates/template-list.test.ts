import type { OwnTemplate, TemplateOffer } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { templateOf } from '../session/test-support';
import { chooseTemplates, groupsOf, idOf } from './template-list';

const templates: TemplateOffer[] = [
  templateOf({ key: 'swot', group: 'strategy', name: 'SWOT-Analyse', words: 'Stärken Lage' }),
  templateOf({ key: 'retro', group: 'retrospectives', name: 'Rückblick', words: 'Retro' }),
  templateOf({ key: 'kanban', group: 'planning', name: 'Kanban', purpose: 'Aufgaben im Blick' }),
  templateOf({ key: 'boat', group: 'retrospectives', name: 'Segelboot', words: 'Rückschau' }),
];
const own: OwnTemplate = {
  id: 'own',
  name: 'Rückblick der Werkstatt',
  audience: { type: 'personal' },
  mayDelete: true,
  objects: [],
};

it.each([
  ['', null, ['own', 'retro', 'boat', 'kanban', 'swot']],
  ['', 'own', ['own']],
  ['', 'retrospectives', ['retro', 'boat']],
  ['ruckblick', null, ['own', 'retro']],
  ['staerken', null, []],
  ['stärken lage', null, ['swot']],
  ['aufgaben', null, ['kanban']],
  ['aufgaben', 'strategy', []],
] as const)(
  'BRD-06 AK3: with "%s" searched in %s should find what fits, group by group',
  (search, group, ids) => {
    const found = chooseTemplates([own, ...templates], search, group);

    expect(found.flatMap((each) => each.templates.map(idOf))).toEqual(ids);
  },
);

it('BRD-06 AK3: with some templates should offer the groups that have any', () => {
  expect(groupsOf(templates, true)).toEqual(['own', 'retrospectives', 'planning', 'strategy']);
  expect(groupsOf(templates, false)).toEqual(['retrospectives', 'planning', 'strategy']);
});
