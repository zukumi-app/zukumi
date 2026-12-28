import { withSentProps } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { boardObject, withTexts } from '../board/test-support';
import { newId } from '../connection/test-support';
import { draftOf } from './begun-texts';
import {
  typed,
  now,
  startOptions,
  closed,
  focused,
  engine,
  objects,
  session,
  engineState,
  writing,
  note,
  look,
  begin,
  end,
  adopt,
  writeBegun,
  keepText,
  hello,
  invited,
  prepareWriting,
  endWriting,
  prepare,
  choose,
  captionField,
  captionPlace,
} from './test-support/writing-page';

vi.mock(import('./text-field'), () => ({ openTextField: vi.fn() }));

vi.mock(import('./start-field'), () => ({
  openStartField: (options) => {
    startOptions.push(options);
    return {
      hasFocus: true,
      written: typed.value?.text ?? '',
      focus: focused,
      rest: vi.fn<() => void>(),
      take: () => typed.value,
      close: closed,
    };
  },
  listenForObject: () => ({ close: () => now.pressed }),
}));

vi.mock(import('./writing-desk'), { spy: true });

beforeEach(prepareWriting);

afterEach(endWriting);

it('ZUS-05: with the page left before the full field is there should keep the first characters', async () => {
  objects.clear();
  session.isUntouched = true;
  typed.value = hello;
  const prepared = prepare();

  writing.save();

  const props: unknown = expect.objectContaining({ ...look, x: 10, y: 20 });
  expect(writeBegun).toHaveBeenCalledExactlyOnceWith([
    expect.objectContaining({
      field: 'text',
      text: 'Hello',
      draft: { kind: 'note', props },
    }),
  ]);
  await prepared;
});

it('ZUS-05: with first characters left by a reload should put them on the board', async () => {
  objects.clear();
  session.isUntouched = true;
  now.begun = [{ object: note.id, field: 'text', text: 'Hello', draft: draftOf(note) }];

  await prepare();

  const object: unknown = expect.objectContaining({ id: note.id });
  expect(begin).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ object, isDraft: true }));
  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
  expect(end).toHaveBeenCalled();
  expect(invited).not.toHaveBeenCalled();
  expect(writeBegun).toHaveBeenLastCalledWith([]);
});

it('ZUS-05: with the object gone after a reload should keep the first characters aside', async () => {
  now.begun = [{ object: newId(), field: 'text', text: 'Hello', draft: null }];

  await prepare();

  expect(begin).not.toHaveBeenCalled();
  expect(keepText).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ object: now.begun[0]?.object, field: 'text' }),
    'deleted',
  );
});

it.each([
  ['nothing on it', false, null, 'text'],
  ['a chosen text', true, captionField, captionField],
])(
  'OBJ-04 AK20: with a connector clicked that has %s should wait for characters there',
  async (_, hasText, chosenCaption, field) => {
    const plain = boardObject('connector', hasText ? captionPlace : {}, { id: newId() });
    const connector = hasText ? withTexts(plain, { [captionField]: 'Yes' }) : plain;
    objects.set(connector.id, connector);
    await prepare();

    engineState.value = {
      ...engine.state,
      selection: [connector.id],
      selectedBy: 'pointer',
      chosenCaption,
    };
    await nextTick();

    expect(begin).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ object: connector, field, isWaiting: true }),
    );
  },
);

it('OBJ-04 AK20: with a click on the line beside its texts should leave open which one is meant', async () => {
  const connector = withTexts(boardObject('connector', captionPlace, { id: newId() }), {
    [captionField]: 'Yes',
  });
  objects.set(connector.id, connector);
  await prepare();

  await choose(connector.id);

  expect(begin).not.toHaveBeenCalled();
});

it('OBJ-04 AK18, ZUS-05: with a new text begun before a reload should go on with it at its place', async () => {
  const connector = boardObject('connector', {}, { id: newId() });
  objects.set(connector.id, connector);
  const drawn = withSentProps(connector, captionPlace);
  now.begun = [{ object: connector.id, field: captionField, text: 'Ye', draft: draftOf(drawn) }];

  await prepare();

  expect(begin).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ field: captionField, isDraft: true }),
  );
  expect(begin.mock.lastCall?.[0].object.props).toMatchObject(captionPlace);
  expect(adopt).toHaveBeenCalledWith(expect.objectContaining({ text: 'Ye' }));
});

it('OBJ-04 AK18, ZUS-05: with the text removed by someone else before a reload should keep the words', async () => {
  const connector = boardObject('connector', {}, { id: newId() });
  objects.set(connector.id, connector);
  now.begun = [{ object: connector.id, field: captionField, text: 'Ye', draft: null }];

  await prepare();

  expect(begin).not.toHaveBeenCalled();
  expect(keepText).toHaveBeenCalledWith(
    expect.objectContaining({ object: connector.id, field: captionField }),
    'deleted',
  );
});

it('ZUS-05: with first characters not stored on the board yet should keep them for a reload', async () => {
  now.begun = [{ object: note.id, field: 'text', text: 'Hello', draft: null }];
  const safe = Promise.withResolvers<undefined>();
  now.whenSafe = () => safe.promise;
  await prepare();
  await nextTick();
  const before = writeBegun.mock.calls.length;

  safe.resolve(undefined);
  await vi.waitUntil(() => writeBegun.mock.calls.length > 0);

  expect(before).toBe(0);
  expect(writeBegun).toHaveBeenLastCalledWith([]);
});
