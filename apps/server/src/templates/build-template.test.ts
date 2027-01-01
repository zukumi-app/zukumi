import { exampleObject, exampleText } from '@zukumi/model/testing';
import { clearContents, kinds, languages, objectRect, tableOf, type Id } from '@zukumi/model';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { readContent } from '../content.ts';
import { buildTemplate } from './build-template.ts';
import { catalogue, isTemplateKey, templateKeys, type TemplateKey } from './catalogue.ts';
import { pictureOf } from './template-picture.ts';

const contentSchema = z.record(z.string(), z.unknown());
const everyTemplate = templateKeys.flatMap((key) =>
  languages.map((language) => [key, language] as const),
);

/** Everything but the ids and the texts. Topics of a mind map are as wide as what they say. */
function structureOf(key: TemplateKey, language: (typeof languages)[number]): string {
  const { objects, steps } = buildTemplate(key, language);
  const parts = {
    objects: objects.map(({ kind, props }) =>
      kind === 'mindmap_node' ? { kind, props: { ...props, x: 0, width: 0 } } : { kind, props },
    ),
    steps: steps.map(({ activity: { type }, durationMs }) => ({ type, durationMs })),
  };
  const names = new Map<string, string>();
  return JSON.stringify(parts).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (id) => {
    names.set(id, names.get(id) ?? `id ${String(names.size)}`);
    return names.get(id) ?? id;
  });
}

it.each(everyTemplate)('BRD-06 AK1: with "%s" in "%s" should be complete', (key, language) => {
  const { name, purpose, objects, steps, minutes, people } = buildTemplate(key, language);

  expect([name, purpose]).not.toContain('');
  expect(objects.length).toBeGreaterThan(3);
  expect(steps).toHaveLength(catalogue[key].steps.length);
  expect(minutes.from).toBeLessThan(minutes.to);
  expect(people.from).toBeLessThanOrEqual(people.to);
});

it.each(templateKeys)('BRD-06 AK1: with "%s" should look the same in every language', (key) => {
  const [first, ...others] = languages.map((language) => structureOf(key, language));

  expect(others.length).toBeGreaterThan(0);
  expect(others.every((other) => other === first)).toBe(true);
});

it.each(templateKeys)('NOT-02 AK3: with "%s" should bring notes of the two formats only', (key) => {
  const notes = buildTemplate(key, 'en').objects.filter(({ kind }) => kind === 'note');

  const refused = notes.filter(({ props }) => !kinds.note.schema.safeParse(props).success);

  expect(refused).toEqual([]);
});

it.each(templateKeys)('BRD-06 AK4: with "%s" should name nobody', (key) => {
  const { objects } = buildTemplate(key, 'en');

  const people = objects.flatMap(({ props }) => [
    'author' in props ? props.author : null,
    'assignee' in props ? props.assignee : null,
  ]);
  expect(new Set(people)).toEqual(new Set([null]));
});

it.each(templateKeys)('BRD-06 AK5: with "%s" should hold nothing fast', (key) => {
  const { objects } = buildTemplate(key, 'en');

  expect(objects.filter(({ props }) => props.locked || props.protected)).toEqual([]);
});

it.each(['story_map', 'roadmap'] as const)(
  'WRK-14 AK1: with "%s" should let the next group begin with empty notes',
  (key) => {
    const { objects } = buildTemplate(key, 'en');
    const notes = objects.filter(({ kind }) => kind === 'note').map(({ id }) => id);

    const { cleared } = clearContents(objects, {
      hasReactions: () => false,
      contentUpdate: () => '',
    });

    expect(notes.length).toBeGreaterThan(0);
    expect(cleared).toEqual(notes);
  },
);

it.each(templateKeys)(
  'WRK-14 AK1: with "%s" and its contents cleared should leave what the next group works with',
  (key) => {
    const { objects } = buildTemplate(key, 'en');
    const filledIn = objects.filter(({ kind }) => ['note', 'card', 'table'].includes(kind));

    const { cleared, kept } = clearContents(objects, {
      hasReactions: () => false,
      contentUpdate: () => '',
    });

    expect(filledIn.map(({ id }) => id)).toEqual(expect.arrayContaining(cleared));
    expect(kept).toEqual([]);
  },
);

it.each(templateKeys)('BRD-06 AK2: with "%s" should keep everything inside of its frame', (key) => {
  const { objects } = buildTemplate(key, 'en');
  const byId = new Map(objects.map((object) => [object.id, object]));
  const rectOf = (id: Id) => {
    const object = byId.get(id);
    if (object === undefined) throw new Error('Something refers to nothing');
    return objectRect(object, (other) => byId.get(other));
  };

  const outside = objects.filter(({ id, props: { parent } }) => {
    if (parent === null) return false;
    const [inner, outer] = [rectOf(id), rectOf(parent)];
    return (
      inner.x < outer.x ||
      inner.y < outer.y ||
      inner.x + inner.width > outer.x + outer.width ||
      inner.y + inner.height > outer.y + outer.height
    );
  });
  expect(outside.map(({ kind }) => kind)).toEqual([]);
});

it.each(languages)(
  'BRD-06 AK1: with the content in "%s" should have no texts without a template',
  (language) => {
    const written = Object.keys(contentSchema.parse(readContent(language, 'templates')));

    expect(written.filter((key) => !isTemplateKey(key))).toEqual([]);
  },
);

it.each(['en', 'de'] as const)(
  'BRD-06 AK1: with the content in "%s" should have the texts of all templates',
  (language) => {
    expect(Object.keys(contentSchema.parse(readContent(language, 'templates'))).toSorted()).toEqual(
      templateKeys.toSorted(),
    );
  },
);

it('BRD-06 AK1: with the retrospectives should have two that write hidden, vote and agree on actions', () => {
  const retrospectives = templateKeys.filter((key) => catalogue[key].group === 'retrospectives');

  expect(retrospectives).toHaveLength(2);
  for (const key of retrospectives) {
    const { objects, steps } = buildTemplate(key, 'en');
    const activities = steps.map(({ activity }) => activity.type);
    expect(activities).toEqual(expect.arrayContaining(['hidden', 'vote']));
    expect(objects.some(({ kind }) => kind === 'table')).toBe(true);
  }
});

it.each(templateKeys)('BRD-06 AK1: with "%s" should draw a small picture of it', (key) => {
  const { objects, cover } = buildTemplate(key, 'en');

  const { width, height, layers } = pictureOf(objects, cover, 'ltr');

  expect(Math.min(width, height)).toBeGreaterThan(0);
  expect(layers.length).toBeGreaterThan(1);
  expect(layers.map(({ path }) => path).join('')).not.toMatch(/NaN|undefined|Infinity/);
});

it('BRD-06 AK1: with a table in Arabic should draw its first column on the right', () => {
  let count = 0;
  const nextNumber = (): number => {
    count += 1;
    return count;
  };
  const lines = tableOf(1, 2, () => `00000000-0000-4000-8000-00000000000${String(nextNumber())}`);
  const cell = 'cell/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002';
  const objects = [
    exampleObject('frame', 'f', { width: 440, height: 64 }),
    exampleObject('table', 't', { parent: 'f', ...lines }, { [cell]: exampleText('t', 'First') }),
  ];

  const startOf = (direction: 'ltr' | 'rtl'): string | undefined =>
    pictureOf(objects, 'f', direction).layers.find(({ color }) => color === 'ink-soft')?.path;

  expect(startOf('ltr')).toMatch(/^M14 /);
  expect(startOf('rtl')).toMatch(/^M234 /);
});
