import { emptyTextField, kinds, plainText, type BoardObject, type ObjectOf } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it } from 'vitest';
import { jonas, newId, openTab, pass } from '../connection/test-support';
import {
  noText,
  server,
  session,
  engine,
  desk,
  prepareDesk,
  type,
  erase,
  onBoard,
} from './test-support';

beforeEach(prepareDesk);

const captionId = newId();
const captionPlace = { at: 0.25, offset: 0 };
const captionName = `captions/${captionId}` as const;
const captionField = `caption/${captionId}`;

/** A connector on the board, and the same with a place for a text that nobody has written yet. */
function createConnector(): {
  connector: ObjectOf<'connector'>;
  draft: ObjectOf<'connector'>;
} {
  const object = newId();
  const props = { ...kinds.connector.defaults(), x: 0, y: 0, order: 'V00000' } as const;
  session.perform({ operations: [{ op: 'create', object, kind: 'connector', props }] });
  const connector = onBoard(object);
  if (connector.kind !== 'connector') throw new Error('The object is no connector');
  const withPlace = { ...connector.props, [captionName]: captionPlace };
  return { connector, draft: { ...connector, props: withPlace } };
}
const beginCaption = (object: BoardObject, isDraft: boolean): void => {
  desk.begin({ object, field: captionField, isDraft, caret: 'end' });
};
const savedOn = ({ id }: BoardObject) => {
  const { props, texts } = server.board.state.objects.get(id) ?? {};
  const content = texts?.[captionField]?.content;
  return {
    place: new Map<string, unknown>(Object.entries(props ?? {})).get(captionName) ?? null,
    text: content === undefined ? null : plainText(content),
  };
};
/** The text is on the board, and its field is closed. */
async function writeCaption(text: string): Promise<BoardObject> {
  const { connector, draft } = createConnector();
  beginCaption(draft, true);
  type(text);
  await pass();
  desk.end();
  await pass();
  return connector;
}

it('OBJ-04 AK18: with a new text on a connector should save its place with the first character', async () => {
  const { connector, draft } = createConnector();
  beginCaption(draft, true);
  await pass();
  const before = savedOn(connector);

  type('Y');
  await pass();

  expect(before).toEqual({ place: null, text: null });
  expect(savedOn(connector)).toEqual({ place: captionPlace, text: 'Y' });
  expect(engine.setDraft).toHaveBeenLastCalledWith(null);
});

it('OBJ-04 AK18: with a new text left empty should leave the connector as it was', async () => {
  const { connector, draft } = createConnector();
  await pass();
  const { length } = server.board.entries;
  beginCaption(draft, true);

  desk.end();
  await pass();

  expect(server.board.entries).toHaveLength(length);
  expect(savedOn(connector)).toEqual({ place: null, text: null });
  expect(engine.setDraft).toHaveBeenLastCalledWith(null);
});

it('OBJ-04 AK18: with a new text taken back and repeated should come and go as a whole', async () => {
  const connector = await writeCaption('Yes');

  session.undo();
  await pass();
  const undone = savedOn(connector);
  session.redo();
  await pass();

  expect(undone).toEqual({ place: null, text: null });
  expect(savedOn(connector)).toEqual({ place: captionPlace, text: 'Yes' });
});

it('OBJ-04 AK18: with all characters of a text on a connector deleted should remove it on leaving', async () => {
  const connector = await writeCaption('Yes');
  beginCaption(onBoard(connector.id), false);
  erase();

  desk.end();
  await pass();

  expect(savedOn(connector)).toEqual({ place: null, text: null });
});

it('OBJ-04 AK22: with a connector changed by someone else should show that around a new text', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const { connector, draft } = createConnector();
  await pass();
  beginCaption(draft, true);

  other.session.perform({
    operations: [{ op: 'set', object: connector.id, props: { color: 'brick' } }],
  });
  await pass();

  expect(engine.setDraft.mock.lastCall?.[0]?.props).toMatchObject({
    color: 'brick',
    [captionName]: captionPlace,
  });
});

it('OBJ-04 AK22: with two people writing new texts on a connector should keep both', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const { connector, draft } = createConnector();
  await pass();
  beginCaption(draft, true);
  type('Yes');
  const theirs = newId();
  const { id: object } = connector;
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'No' }] }],
  };
  other.session.perform({
    operations: [
      { op: 'set', object, props: { [`captions/${theirs}`]: { at: 0.75, offset: 0 } } },
      {
        op: 'text',
        object,
        field: `caption/${theirs}`,
        generation: object,
        update: textUpdateFrom(content, emptyTextField(object)),
      },
    ],
  });

  await pass();

  const texts = server.board.state.objects.get(object)?.texts ?? {};
  expect(savedOn(connector).text).toBe('Yes');
  expect(plainText(texts[`caption/${theirs}`]?.content ?? noText)).toBe('No');
});

it('OBJ-04 AK22, ZUS-05 AK2: with the connector deleted before the first character should keep the text', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const { connector, draft } = createConnector();
  await pass();
  beginCaption(draft, true);
  other.session.perform({ operations: [{ op: 'delete', object: connector.id }] });
  await pass();

  type('Yes');
  await pass();

  expect(session.state.keptTexts.map(({ content }) => plainText(content))).toEqual(['Yes']);
});
