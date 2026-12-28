import { kinds, languages, objectRect, type Id } from '@zukumi/model';
import { templateKeys, type TemplateKey } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { buildTemplate } from './build-template.ts';

const everyTemplate = templateKeys.flatMap((key) =>
  languages.map((language) => [key, language] as const),
);

/** Everything but the ids and the texts. */
function structureOf(key: TemplateKey, language: (typeof languages)[number]): string {
  const { objects, steps } = buildTemplate(key, language);
  const parts = {
    objects: objects.map(({ kind, props }) => ({ kind, props })),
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
  expect(objects.length).toBeGreaterThan(5);
  expect(steps.length).toBeGreaterThan(0);
  expect(minutes.from).toBeLessThan(minutes.to);
  expect(people.from).toBeLessThan(people.to);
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

it.each(templateKeys)('BRD-06 AK5: with "%s" should hold frames and instructions fast', (key) => {
  const { objects } = buildTemplate(key, 'en');

  const fixed = objects.filter(({ kind }) => kind === 'frame' || kind === 'text');
  expect(fixed.length).toBeGreaterThan(1);
  expect(fixed.every(({ props }) => props.locked && props.protected)).toBe(true);
});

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
