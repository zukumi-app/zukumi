import { randomUUID } from 'node:crypto';
import { boardObjectSchema, kinds, orderBetween, type BoardObject, type Id } from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import { NamelessNotes } from './nameless-notes.ts';

function note(author: Id | null): BoardObject {
  return boardObjectSchema.parse({
    ...{ id: randomUUID(), kind: 'note', texts: {}, createdSeq: 0, changedSeqs: {} },
    props: { ...kinds.note.defaults(), x: 0, y: 0, order: orderBetween(null, null), author },
  });
}

function board(...notes: readonly BoardObject[]): ReadonlyMap<Id, BoardObject> {
  return new Map(notes.map((each) => [each.id, each]));
}

it('WRK-04 AK14: with notes without an author should except only those from a template', async () => {
  const [named, nameless, fromTemplate] = [note(randomUUID()), note(null), note(null)];
  const notes = new NamelessNotes(() => Promise.resolve(new Set([fromTemplate.id])));

  await notes.learn(board(named, nameless, fromTemplate));

  expect([named, nameless, fromTemplate].map((each) => notes.has(each))).toEqual([
    false,
    true,
    false,
  ]);
});

it('WRK-04 AK14: with a note not asked about yet should count it as nameless', () => {
  const notes = new NamelessNotes(() => Promise.resolve(new Set()));

  const isNameless = notes.has(note(null));

  expect(isNameless).toBe(true);
});

it('with nothing new on the board should not ask again', async () => {
  const [known, added] = [note(null), note(null)];
  const ask = vi.fn(() => Promise.resolve(new Set<Id>()));
  const notes = new NamelessNotes(ask);
  await notes.learn(board(known, note(randomUUID())));
  await notes.learn(board(known));

  await notes.learn(board(known, added));

  expect(ask.mock.calls).toEqual([[[known.id]], [[added.id]]]);
});

it('with a board that has not changed should not look through it again', async () => {
  const objects = board(note(null), note(randomUUID()));
  const look = vi.spyOn(objects, 'values');
  const notes = new NamelessNotes(() => Promise.resolve(new Set()));

  for (let round = 0; round < 100; round += 1) await notes.learn(objects);

  expect(look).toHaveBeenCalledOnce();
});

it('with many people coming at once should ask once, and only about new notes after a change', async () => {
  const [known, added] = [note(null), note(null)];
  const answer = Promise.withResolvers<ReadonlySet<Id>>();
  const ask = vi.fn(() => answer.promise);
  const notes = new NamelessNotes(ask);
  const [before, after] = [board(known), board(known, added)];

  const all = [...Array.from({ length: 20 }, () => before), after].map((each) => notes.learn(each));
  await vi.waitFor(() => {
    expect(ask).toHaveBeenCalled();
  });
  answer.resolve(new Set([known.id]));
  await Promise.all(all);

  expect(ask.mock.calls).toEqual([[[known.id]], [[added.id]]]);
  expect([known, added].map((each) => notes.has(each))).toEqual([false, true]);
});

it('WRK-04 AK14: after a failure should keep the note nameless and ask again', async () => {
  const fromTemplate = note(null);
  const ask = vi
    .fn<() => Promise<ReadonlySet<Id>>>()
    .mockRejectedValueOnce(new Error('no connection'))
    .mockResolvedValueOnce(new Set([fromTemplate.id]));
  const [notes, objects] = [new NamelessNotes(ask), board(fromTemplate)];

  const attempts = await Promise.allSettled([notes.learn(objects), notes.learn(objects)]);
  const isNamelessMeanwhile = notes.has(fromTemplate);
  await notes.learn(objects);

  expect(attempts.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
  expect(isNamelessMeanwhile).toBe(true);
  expect(notes.has(fromTemplate)).toBe(false);
  expect(ask).toHaveBeenCalledTimes(2);
});
