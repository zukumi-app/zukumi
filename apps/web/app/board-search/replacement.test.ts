import {
  limits,
  plainText,
  type BoardObject,
  type Id,
  type SearchHit,
  type TextField,
} from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { boardObject } from '../board/test-support';
import { replaceHits, type ReplaceRanges } from './replacement';

let objects: Map<Id, BoardObject>;
const view = { get: (id: Id) => objects.get(id) };

beforeEach(() => {
  objects = new Map();
  return () => {
    vi.restoreAllMocks();
  };
});

function put(id: Id, text: string, title?: string): void {
  const object =
    title === undefined
      ? boardObject('note', {}, { id, text })
      : boardObject('link_card', { title }, { id });
  objects.set(id, object);
}

const hit = (object: Id, field = 'text'): SearchHit => ({
  object,
  place: { field, paragraph: 0, start: 0, end: 5 },
});

/** Enough of the text format for texts with one paragraph and one hit at their beginning. */
const replaceRanges = vi.fn<ReplaceRanges>(({ content }, _places, replacement) => {
  const text = replacement + plainText(content).slice(5);
  const paragraph = { type: 'paragraph' as const, content: [{ type: 'text' as const, text }] };
  return { update: `update to ${text}`, after: { type: 'doc', content: [paragraph] } };
});

it('SVE-01 AK3: with hits in a text and in a property should change both', async () => {
  put('note', 'Kasse auf');
  put('card', '', 'Kasse zu');

  const { operations, texts, contents, replaced } = await replaceHits(
    [hit('note'), hit('card', 'title')],
    'Theke',
    { view, replaceRanges },
  );

  expect(operations).toMatchObject([
    { op: 'text', object: 'note', update: 'update to Theke auf' },
    { op: 'set', object: 'card', props: { title: 'Theke zu' } },
  ]);
  expect(texts.map(({ content }) => plainText(content))).toEqual(['Theke auf']);
  expect(contents.map(({ before }) => plainText(before))).toEqual(['Kasse auf']);
  expect(replaced).toBe(2);
});

it('SVE-01 AK3: with a text that would become too long should leave it', async () => {
  put('note', `Kasse${'x'.repeat(limits.textCharacters - 5)}`);

  const { operations, replaced } = await replaceHits([hit('note')], 'Kassenhaus', {
    view,
    replaceRanges,
  });

  expect([operations, replaced]).toEqual([[], 0]);
});

it('SVE-01 AK3: with a text changed by somebody else meanwhile should leave this one and replace the others', async () => {
  put('first', 'Kasse auf');
  put('second', 'Kasse zu');
  put('gone', 'Kasse weg');
  // Every text takes longer than a turn, so others can act after each.
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const slowly: ReplaceRanges = (field: TextField, places, replacement) => {
    now += 20;
    return replaceRanges(field, places, replacement);
  };

  const replacing = replaceHits([hit('first'), hit('second'), hit('gone')], 'Theke', {
    view,
    replaceRanges: slowly,
  });
  put('first', 'Neu: Kasse auf');
  objects.delete('gone');
  const { operations, replaced } = await replacing;

  expect(operations.map(({ object }) => object)).toEqual(['second']);
  expect(replaced).toBe(1);
});

it('SVE-01 AK3: with a text changed before its turn should not cut into the new one', async () => {
  put('first', 'Kasse auf');
  put('note', 'Kasse zu');
  put('card', '', 'Kasse weg');
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const slowly: ReplaceRanges = (field: TextField, places, replacement) => {
    now += 20;
    return replaceRanges(field, places, replacement);
  };

  const replacing = replaceHits([hit('first'), hit('note'), hit('card', 'title')], 'Theke', {
    view,
    replaceRanges: slowly,
  });
  put('note', 'Plan: Kasse zu');
  put('card', '', 'Plan: Kasse weg');
  const { operations, replaced } = await replacing;

  expect(operations.map(({ object }) => object)).toEqual(['first']);
  expect(replaced).toBe(1);
});
