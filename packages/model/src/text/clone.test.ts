import { expect, it } from 'vitest';
import type { Id } from '../base.ts';
import { withProps } from '../object-changes.ts';
import type { BoardObject } from '../objects.ts';
import { emptyTextField, plainText } from '../rich-text.ts';
import { acceptedBy } from '../test-support/applying.ts';
import {
  bob,
  idSource,
  noteObject,
  objectOf,
  richText,
  testId,
} from '../test-support/factories.ts';
import { cloneOperations, cloneSteps, textUpdateFrom } from './index.ts';

const [frame, note, other, line, group] = [testId(1), testId(2), testId(3), testId(4), testId(5)];

/** The copies as the server creates them, in the order of their originals' layers. */
function clonesOf(...objects: BoardObject[]): BoardObject[] {
  const { operations } = cloneOperations(objects, {
    newId: idSource(),
    by: { x: 20, y: 30 },
    order: { below: 'V00005', above: null },
  });
  const { state } = acceptedBy(objects, operations, { actor: bob });
  return [...state.objects.values()].filter(
    ({ id }) => !objects.some((object) => object.id === id),
  );
}

function kindOf(kind: string, objects: readonly BoardObject[]): BoardObject {
  const found = objects.find((object) => object.kind === kind);
  if (found === undefined) throw new Error(`There is no copy of the ${kind}`);
  return found;
}

function end(object: Id | null, x = 0): object {
  return { object, anchor: null, x, y: 0 };
}

it('ZFL-16 AK1: with a note should copy place, look and text under a new id', () => {
  const written = acceptedBy(
    [noteObject(note, { color: 'mint' })],
    [
      {
        op: 'text',
        object: note,
        field: 'text',
        generation: note,
        update: textUpdateFrom(richText('one', 'two'), {
          generation: note,
          content: richText(''),
          state: 'AQEAAAcBBHRleHQDCXBhcmFncmFwaAA=',
        }),
      },
    ],
  ).state.objects.get(note);
  if (written === undefined) throw new Error('The note is there');

  const [copy] = clonesOf(written);

  expect(copy?.id).not.toBe(note);
  expect(copy?.props).toMatchObject({ x: 20, y: 30, color: 'mint', order: 'V00006' });
  expect(plainText(copy?.texts['text']?.content ?? richText(''))).toBe('one\ntwo');
});

it('Q-05: with several objects should stop after each, so that others can go on in between', () => {
  const objects = [noteObject(note), noteObject(other)];
  const options = () => ({
    newId: idSource(),
    by: { x: 20, y: 30 },
    order: { below: 'V00005', above: null },
  });
  const steps = cloneSteps(objects, options());

  const taken = [steps.next(), steps.next(), steps.next()];

  expect(taken.map(({ done }) => done)).toEqual([false, false, true]);
  expect(taken[2]?.value).toEqual(cloneOperations(objects, options()));
});

it('ZFL-16 AK3: with a note of someone else should name who has copied it', () => {
  expect(clonesOf(noteObject(note))[0]?.props).toMatchObject({ author: bob });
});

it('ZFL-16 AK1: with a connector between two copied notes should connect the copies', () => {
  const connector = withProps(objectOf('connector', line), { start: end(note), end: end(other) });

  const copies = clonesOf(noteObject(note), noteObject(other, { x: 500 }), connector);

  const ids = copies.filter(({ kind }) => kind === 'note').map(({ id }) => id);
  expect(kindOf('connector', copies).props).toMatchObject({
    start: { object: ids[0] },
    end: { object: ids[1] },
  });
});

it('ZFL-16 AK1: with a connector that leads outside should give the copy a free end', () => {
  const connector = withProps(objectOf('connector', line), {
    start: end(note),
    end: end(other, 480),
  });

  const copies = clonesOf(noteObject(note), connector);

  expect(kindOf('connector', copies).props).toMatchObject({
    end: { object: null, x: 500, y: 30 },
  });
});

it('ZFL-16 AK1: with a frame and its content should keep the content in the copied frame', () => {
  const copies = clonesOf(objectOf('frame', frame), noteObject(note, { parent: frame }));

  expect(kindOf('note', copies).props.parent).toBe(kindOf('frame', copies).id);
});

it('ZFL-16 AK1: with a locked group should copy it as a new, unlocked group', () => {
  const props = { groups: [group], locked: true };

  const copies = clonesOf(noteObject(note, props), noteObject(other, props));

  const [first, second] = copies.map((copy) => copy.props);
  expect(first?.groups).toEqual(second?.groups);
  expect(first?.groups).not.toEqual([group]);
  expect(copies.some((copy) => copy.props.locked)).toBe(false);
});

it('OBJ-04 AK22, ZFL-16 AK1: with several texts on a connector should copy each to its place', () => {
  const place = { at: 0.2, offset: 12 };
  const connector = withProps(objectOf('connector', line), { [`captions/${other}`]: place });
  const field = `caption/${other}`;
  const texts: BoardObject['texts'] = Object.fromEntries(
    ['text', field].map((name) => [name, { ...emptyTextField(line), content: richText(name) }]),
  );

  const [copy] = clonesOf({ ...connector, texts });

  expect(copy?.props).toMatchObject({ [`captions/${other}`]: place });
  expect(copy?.texts[field]?.content).toEqual(richText(field));
  expect(copy?.texts['text']?.content).toEqual(richText('text'));
});

it('OBJ-04 AK21, ZFL-16 AK1: with texts of their own look on a connector should copy each with it', () => {
  const places = {
    textPlace: { at: 0.6, offset: 0, textDirection: 'across', fontSize: 40 },
    [`captions/${other}`]: {
      at: 0.2,
      offset: 12,
      textDirection: 'along',
      fontSize: 14,
      ownLook: true,
    },
  };
  const connector = withProps(objectOf('connector', line), places);

  const [copy] = clonesOf(connector);

  expect(copy?.props).toMatchObject(places);
});

it('ZFL-16 AK1: with a card turned into a note should copy it without its former description', () => {
  const card = objectOf('card', note);
  const described: BoardObject = {
    ...card,
    texts: {
      ...card.texts,
      title: { ...emptyTextField(note), content: richText('Ladder') },
      description: { ...emptyTextField(note), content: richText('Two metres') },
    },
  };
  const { state } = acceptedBy([described], [{ op: 'convert', object: note, kind: 'note' }]);
  const converted = [...state.objects.values()];

  const copies = clonesOf(...converted);

  expect(copies.map(({ kind }) => kind)).toEqual(['note']);
});
