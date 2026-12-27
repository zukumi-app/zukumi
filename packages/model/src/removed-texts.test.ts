import { expect, it } from 'vitest';
import { type Id } from './base.ts';
import { withProps } from './object-changes.ts';
import { RemovedTexts } from './removed-texts.ts';
import { emptyTextField, plainText, type TextField } from './rich-text.ts';
import { acceptedBy } from './test-support/applying.ts';
import { objectOf, richText, testId } from './test-support/factories.ts';

const [table, other] = [testId(1), testId(2)];
const [first, second, column] = [testId(11), testId(12), testId(21)];
const cellOf = (row: Id): string => `cell/${row}/${column}`;
const textOf = (text: string): TextField => ({ ...emptyTextField(table), content: richText(text) });

/** Counts every text somebody walks past. */
class ObservedTexts extends Map<string, TextField> {
  visited = 0;

  override *[Symbol.iterator](): MapIterator<[string, TextField]> {
    for (const each of super.entries()) {
      this.visited += 1;
      yield each;
    }
  }
}

it('with an entry asked for should find its texts at this object alone, the latest of each', () => {
  const removed = new RemovedTexts(
    new Map([
      [`${table}/${cellOf(first)}`, textOf('old')],
      [`${table}/${cellOf(second)}`, textOf('another row')],
      [`${other}/${cellOf(first)}`, textOf('another table')],
    ]),
  );
  removed.add(table, cellOf(first), textOf('new'));

  const found = [...removed.of(table, [first])];

  expect(found.map(([field, { content }]) => [field, plainText(content)])).toEqual([
    [cellOf(first), 'new'],
  ]);
  expect([...removed.of(table, [column]).keys()]).toEqual([cellOf(first), cellOf(second)]);
});

it('with a text taken back and removed again should find it once more', () => {
  const removed = new RemovedTexts(new Map());
  removed.add(table, cellOf(first), textOf('one'));
  removed.of(table, [first]);
  removed.forget(table, cellOf(first));

  removed.add(table, cellOf(first), textOf('two'));

  const texts = [...removed.of(table, [first]).values()];
  expect(texts.map(({ content }) => plainText(content))).toEqual(['two']);
  expect([...removed.added.keys()]).toEqual([`${table}/${cellOf(first)}`]);
});

it('B8: with many changes of rows in one transaction should walk through the removed texts once', () => {
  const row = { rank: 'V00000', height: 48 };
  const object = withProps(objectOf('table', table), { [`rows/${first}`]: row });
  const removedTexts = new ObservedTexts(
    Array.from({ length: 1_000 }, (_, index) => [
      `${table}/${cellOf(testId(1_000 + index))}`,
      textOf('gone'),
    ]),
  );
  const operations = Array.from({ length: 200 }, (_, index) => ({
    op: 'set' as const,
    object: table,
    props: { [`rows/${first}`]: { ...row, height: 48 + index } },
  }));

  acceptedBy([object], operations, { removedTexts });

  expect(removedTexts.visited).toBeLessThanOrEqual(removedTexts.size);
});
