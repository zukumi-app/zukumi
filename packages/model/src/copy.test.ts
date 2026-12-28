import { describe, expect, it } from 'vitest';
import type { Id } from './base.ts';
import {
  copyObjects,
  restoreOperations,
  withNewTexts,
  withoutHidden,
  withoutLooseEnds,
} from './copy.ts';
import type { ConnectorEnd } from './kinds/connector.ts';
import { kinds } from './kinds/index.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject, ObjectOf } from './objects.ts';
import {
  alice,
  boardState,
  objectOf,
  idSource,
  noteObject,
  richText,
  testId,
} from './test-support/factories.ts';
import { matchingText } from './test-support/matching.ts';
import {
  contentsOf,
  expectNoLooseEnds,
  generation,
  newText,
  nothingHidden,
  restored,
} from './test-support/restoring.ts';
import { newTextField } from './text/document.ts';

const frame = testId(1);
const note = testId(2);
const other = testId(3);
const line = testId(4);
const image = testId(5);

function written(object: BoardObject, ...paragraphs: string[]): BoardObject {
  return { ...object, texts: { text: newTextField(object.id, richText(...paragraphs)) } };
}

function frameObject(id: Id): BoardObject {
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000' };
  return written({ id, kind: 'frame', props, texts: {}, createdSeq: 1, changedSeqs: {} }, 'Ideas');
}

function connectorObject(id: Id, start: Id, end: Id): BoardObject {
  const to = (object: Id): ConnectorEnd => ({ object, anchor: null, x: 0, y: 0 });
  const place = { x: 0, y: 0, order: 'V00001' } as const;
  const connector: ObjectOf<'connector'> = {
    id,
    kind: 'connector',
    props: { ...kinds.connector.defaults(), ...place, start: to(start), end: to(end) },
    texts: {},
    createdSeq: 1,
    changedSeqs: {},
  };
  return written(connector);
}

function imageObject(id: Id, media: Id): BoardObject {
  const props = { ...kinds.image.defaults(), x: 0, y: 0, order: 'V00002', media };
  return { id, kind: 'image', props, texts: {}, createdSeq: 1, changedSeqs: {} };
}

describe('copyObjects', () => {
  it('BRD-04 AK1: with linked objects should lead the references to the copies', () => {
    const inFrame = noteObject(note, { parent: frame, groups: [testId(0x50)] });
    const originals = [frameObject(frame), inFrame, connectorObject(line, note, frame)];

    const { objects, ids } = copyObjects(originals, { newId: idSource(), people: 'kept' });

    const copies = new Map(objects.map((object) => [object.id, object]));
    expect(copies.get(ids.get(note) ?? '')?.props.parent).toBe(ids.get(frame));
    expect(copies.get(ids.get(line) ?? '')?.props).toMatchObject({
      start: { object: ids.get(note) },
      end: { object: ids.get(frame) },
    });
    expectNoLooseEnds(copies);
  });

  it('BRD-04 AK1: with any object should reuse none of the old ids', () => {
    const group = testId(0x50);
    const media = testId(0x60);
    const originals = [
      written(noteObject(note, { groups: [group] }), 'Hello'),
      noteObject(other, { groups: [group] }),
      imageObject(image, media),
    ];

    const { objects, images } = copyObjects(originals, { newId: idSource(), people: 'kept' });

    const text = JSON.stringify(objects);
    expect([note, other, image, group, media].filter((id) => text.includes(id))).toEqual([]);
    expect(objects[0]?.props.groups).toEqual(objects[1]?.props.groups);
    expect(objects[2]?.props).toMatchObject({ media: images.get(media) });
  });

  it('BRD-04 AK1: with a text that was changed should keep nothing of what it was before', () => {
    const original = written(noteObject(note), 'Now');
    const retained = { author: alice, color: 'moss' };

    const { objects } = copyObjects([{ ...original, retained }], {
      newId: idSource(),
      people: 'kept',
    });

    expect(objects).toEqual([
      expect.objectContaining({
        createdSeq: 1,
        changedSeqs: {},
        texts: { text: { generation: objects[0]?.id, content: richText('Now'), state: '' } },
      }),
    ]);
    expect(objects[0]).not.toHaveProperty('retained');
  });
});

describe('copyObjects', () => {
  it.each([
    ['kept', alice],
    ['left_out', null],
  ] as const)('BRD-06 AK4: with people %s should have the author %s', (people, author) => {
    const { objects } = copyObjects([noteObject(note)], { newId: idSource(), people });

    expect(objects[0]?.props).toMatchObject({ author });
  });

  it.each([
    ['kept', alice],
    ['left_out', null],
  ] as const)(
    'BRD-06 AK4, OBJ-14 AK12: with people %s should have %s take care of a shape',
    (people, assignee) => {
      const shape = objectOf('shape', note, { assignee: alice });

      const { objects } = copyObjects([shape], { newId: idSource(), people });

      expect(objects[0]?.props).toMatchObject({ assignee });
    },
  );
});

it('WRK-05 AK3: with a sheet in place of a hidden note should not copy it', () => {
  const props = { ...kinds.hidden_sheet.defaults(), x: 0, y: 0, order: 'V00000' };
  const sheet: BoardObject = {
    id: note,
    kind: 'hidden_sheet',
    props,
    texts: {},
    createdSeq: 1,
    changedSeqs: {},
  };

  const { objects } = copyObjects([sheet, noteObject(other)], {
    newId: idSource(),
    people: 'kept',
  });

  expect(objects.map(({ kind }) => kind)).toEqual(['note']);
});

describe('withNewTexts', () => {
  it('BRD-04 AK1: with a copy should make its texts writable with the same content', () => {
    const [copy] = copyObjects([written(noteObject(note), 'One', 'Two')], {
      newId: idSource(),
      people: 'kept',
    }).objects;
    if (copy === undefined) throw new Error('The copy is missing');

    const { texts } = withNewTexts(copy, (id, _field, content) => newTextField(id, content));

    expect(texts['text']).toEqual({
      generation: copy.id,
      content: richText('One', 'Two'),
      state: matchingText(/.+/),
    });
  });
});

describe('withoutHidden', () => {
  it('WRK-13 AK2: with a hidden object should leave out everything attached to it', () => {
    const inner = noteObject(note, { parent: frame });
    const objects = [
      frameObject(frame),
      inner,
      noteObject(other),
      connectorObject(line, note, other),
    ];

    const visible = withoutHidden(objects, new Set([frame]));

    expect(visible.map(({ id }) => id)).toEqual([other]);
  });
});

describe('withoutLooseEnds', () => {
  it('SVE-04 AK4: with an object gone for good should detach what referred to it', () => {
    const objects = [noteObject(note, { parent: frame }), connectorObject(line, note, other)];

    const [inside, connector] = withoutLooseEnds(objects);

    expect(inside?.props.parent).toBeNull();
    expect(connector?.props).toMatchObject({ start: { object: note }, end: { object: null } });
  });

  it('SVE-04 AK4: with nothing missing should leave the objects as they are', () => {
    const objects = [frameObject(frame), noteObject(note, { parent: frame })];

    expect(withoutLooseEnds(objects)).toEqual(objects);
  });
});

describe('restoreOperations', () => {
  it('SVE-03 AK2: with nothing changed since should have nothing to do', () => {
    const objects = [written(noteObject(note), 'Same')];

    expect(restoreOperations(boardState(objects), objects, nothingHidden)).toEqual([]);
  });

  it('SVE-03 AK2: with later objects should delete them and bring back the missing ones', () => {
    const version = [written(noteObject(note), 'Then')];

    const { state, deleted } = restored(boardState([noteObject(other)]), version);

    expect(contentsOf(state.objects.values())).toEqual(contentsOf(version));
    expect(deleted.map(({ id }) => id)).toEqual([other]);
  });

  it.each([
    ['a frame that is still there', [frameObject(frame)]],
    ['a frame that was deleted', []],
  ])(
    'WRK-13 AK5: with a version in which %s was veiled should show it as it is now',
    (_case, now) => {
      const veiled = withProps(frameObject(frame), { isVeiled: true, x: 40 });

      const { state } = restored(boardState(now), [veiled]);

      expect(state.objects.get(frame)?.props).toMatchObject({ isVeiled: false, x: 40 });
    },
  );

  it('SVE-03 AK3: with another object changed should leave the numbers of the rest alone', () => {
    const same = written(noteObject(other, {}, { createdSeq: 3, changedSeqs: { x: 7 } }), 'Same');
    const moved = noteObject(note, { x: 40 });

    const { state } = restored(boardState([moved, same]), [noteObject(note), same]);

    expect(state.objects.get(other)).toBe(same);
    expect(state.objects.get(note)).toMatchObject({ props: { x: 0 }, createdSeq: 11 });
  });
});

describe('restoreOperations', () => {
  it('SVE-03 AK3: with a text that differs should replace it by one of its own', () => {
    const now = written(noteObject(note), 'Later');

    const { state } = restored(boardState([now]), [written(noteObject(note), 'Then')]);

    expect(state.objects.get(note)?.texts['text']).toMatchObject({
      generation,
      content: richText('Then'),
    });
  });

  it('SVE-03 AK3: with a moved object should not disturb whoever writes in it', () => {
    const now = written(noteObject(note, { x: 40 }), 'Same');

    const { state } = restored(boardState([now]), [written(noteObject(note), 'Same')]);

    expect(state.objects.get(note)?.texts).toEqual(now.texts);
  });

  it('WRK-13 AK2: with a frame hidden since should leave it alone and bring nothing into it', () => {
    const hiddenFrame = withProps(frameObject(frame), { x: 500 });
    const version = [frameObject(frame), noteObject(note, { parent: frame }), noteObject(other)];
    const hidden = new Set([frame, note]);

    const { state } = restored(boardState([hiddenFrame]), version, { hidden, newText });

    expect([...state.objects.keys()].toSorted()).toEqual([frame, other]);
    expect(state.objects.get(frame)).toBe(hiddenFrame);
  });

  it('WRK-13 AK2: with a hidden frame in one that goes should leave no reference to it', () => {
    const outer = frameObject(other);
    const inner = withProps(frameObject(frame), { parent: other });

    const { state } = restored(boardState([outer, inner]), [], {
      hidden: new Set([frame]),
      newText,
    });

    expect([...state.objects.keys()]).toEqual([frame]);
    expectNoLooseEnds(state.objects);
  });
});
