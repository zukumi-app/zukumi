import { kinds } from '@zukumi/model';
import { completePreferences } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { templatesFrom } from '../toolbar/templates';
import { newContent, type ContentKind } from './new-content';
import { linkContent, stickerContent } from './plain-content';

const templates = templatesFrom(completePreferences().toolDefaults);
const titles = ['To do', 'Done'];
const create = (kind: ContentKind, isOn = true) =>
  newContent(kind, templates, titles, { newId: () => crypto.randomUUID(), isOn: () => isOn });

it.each(['card', 'kanban', 'lanes', 'mindmap_node', 'table'] as const)(
  'ZFL-11 AK1: with %s inserted should create something valid',
  (kind) => {
    const { template } = create(kind);
    const props = { ...template.props, x: 0, y: 0, order: 'V00000' };

    expect(kinds[kind].createSchema.safeParse(props).success).toBe(true);
  },
);

it('with a document inserted should create a text whose signs have a meaning', () => {
  const { template, writeIn } = create('document');
  const props = { ...template.props, x: 0, y: 0, order: 'V00000' };

  expect(template.kind).toBe('text');
  expect(kinds.text.createSchema.parse(props)).toMatchObject({
    readAs: 'markdown',
    sizing: 'fixed',
  });
  expect(writeIn).toBe('text');
});

it('with a document inserted while Markdown is off should show its words as they are', () => {
  expect(create('document', false).template.props).toMatchObject({ readAs: 'text' });
});

it('OBJ-10 AK1: with a kanban board should name its columns', () => {
  const { template, texts } = create('kanban');

  const columns = Object.keys(template.props).filter((name) => name.startsWith('columns/'));
  expect(Object.keys(texts)).toEqual(columns.map((name) => name.replace('columns', 'title')));
  expect(Object.values(texts)).toEqual(titles);
});

it('OBJ-08 AK2: with a table should go on writing in a cell that is there', () => {
  const { template, writeIn } = create('table');

  const [, row, column] = writeIn?.split('/') ?? [];
  expect(template.props).toHaveProperty([`rows/${row ?? ''}`]);
  expect(template.props).toHaveProperty([`columns/${column ?? ''}`]);
});

it('OBJ-12: with a sticker or an address chosen should carry it', () => {
  expect(stickerContent('rocket').template.props).toMatchObject({ emoji: 'rocket' });
  expect(linkContent('https://example.com/a').template.props).toMatchObject({
    url: 'https://example.com/a',
  });
});
