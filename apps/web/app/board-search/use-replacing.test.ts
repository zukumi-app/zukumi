import { exampleText } from '@zukumi/model/testing';
import { limits, plainText, type Id } from '@zukumi/model';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, shallowRef, type EffectScope } from 'vue';
import { ApiError } from '../api/request';
import { loadEngineParts } from '../board/engine-parts';
import { FakeEngine } from '../board/test-support';
import type { BoardSession } from '../connection/board-session';
import { newId, noteProps, openTab, pass, TestServer } from '../connection/test-support';
import { textUpdateFrom } from '@zukumi/model/text';
import { useBoardSearch } from './use-board-search';
import { useReplacing } from './use-replacing';

let server: TestServer;
let session: BoardSession;
let scope: EffectScope;
let search: ReturnType<typeof useBoardSearch>;
let replacing: ReturnType<typeof useReplacing>;
const ids: Id[] = [];
const locked = new Set<Id>();
const done = vi.fn<() => void>();
const secure = vi.fn<() => Promise<void>>();

// On a busy machine loading takes longer than a test may, and it is not what they are about.
beforeAll(async () => {
  await Promise.all([import('./search-tools'), import('./replacement'), loadEngineParts()]);
});
beforeEach(async () => {
  vi.useFakeTimers();
  done.mockReset();
  secure.mockReset().mockResolvedValue();
  locked.clear();
  ids.length = 0;
  server = new TestServer();
  ({ session } = await openTab(server));
  await pass();
  const engine = new FakeEngine({ onIntent: () => undefined, onState: () => undefined });
  engine.readingOrder.mockImplementation(() => [...ids]);
  const revision = shallowRef(0);
  scope = effectScope();
  scope.run(() => {
    search = useBoardSearch({
      board: () => ({ engine, session }),
      revision: () => revision.value,
      askAgain: () => Promise.resolve(),
    });
    replacing = useReplacing({
      session: () => session,
      search,
      mayChange: ({ id }) => !locked.has(id),
      secure,
      done,
    });
  });
});
afterEach(() => {
  scope.stop();
  session.stop();
  vi.useRealTimers();
});

const doc = (text: string) => ({
  type: 'doc' as const,
  content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text }] }],
});

function write(text: string): Id {
  const object = newId();
  session.perform({
    operations: [
      { op: 'create', object, kind: 'note', props: noteProps() },
      {
        op: 'text',
        object,
        field: 'text',
        generation: object,
        update: textUpdateFrom(doc(text), exampleText(object, '')),
      },
    ],
    texts: [{ object, field: 'text', content: doc(text) }],
  });
  ids.push(object);
  return object;
}

async function find(text: string): Promise<void> {
  await pass();
  search.open();
  await vi.dynamicImportSettled();
  search.change({ text });
  await pass(100);
}

const contents = () =>
  ids.map((id) => {
    const content = session.view.get(id)?.texts['text']?.content;
    return content === undefined ? null : plainText(content);
  });
const savedContents = () =>
  ids.map((id) => plainText(server.board.state.objects.get(id)?.texts['text']?.content ?? doc('')));
const inView = () => {
  const hit = search.hits.value[search.current.value];
  return hit === undefined ? null : [ids.indexOf(hit.object), hit.place?.start];
};

it('SVE-01 AK3: with all hits replaced should change every text and say how many', async () => {
  write('Kasse auf, Kasse zu');
  write('Leim');
  write('Zur Kasse');
  await find('kasse');

  await replacing.replaceAll('Theke');
  await pass();

  expect(savedContents()).toEqual(['Theke auf, Theke zu', 'Leim', 'Zur Theke']);
  expect(done).toHaveBeenCalledExactlyOnceWith({ replaced: 3, left: 0 });
});

it('SVE-01 AK3: with all hits replaced should take everything back in one step', async () => {
  write('Kasse auf');
  write('Zur Kasse');
  await find('kasse');
  await replacing.replaceAll('Theke');
  await pass();

  session.undo();
  await pass();

  expect(savedContents()).toEqual(['Kasse auf', 'Zur Kasse']);
});

it('SVE-01 AK3: with a replacement taken back should repeat it', async () => {
  write('Kasse auf');
  await find('kasse');
  await replacing.replaceAll('Theke');
  session.undo();

  session.redo();
  await pass();

  expect(savedContents()).toEqual(['Theke auf']);
});

it('SVE-01 AK3: with one hit replaced should leave the others and go on to the next', async () => {
  write('Kasse auf, Kasse zu');
  write('Zur Kasse');
  await find('kasse');

  await replacing.replace('Theke');

  expect(contents()).toEqual(['Theke auf, Kasse zu', 'Zur Kasse']);
  expect(inView()).toEqual([0, 11]);
});

it('SVE-01 AK3: with the word contained in what replaces it should not replace it again', async () => {
  write('Kasse auf, Kasse zu');
  await find('kasse');

  await replacing.replace('Hauptkasse');
  await replacing.replace('Hauptkasse');

  expect(contents()).toEqual(['Hauptkasse auf, Hauptkasse zu']);
});

it('SVE-01 AK3: with a hit nobody may change should leave it and count it', async () => {
  write('Kasse auf');
  locked.add(write('Kasse zu'));
  await find('kasse');

  await replacing.replaceAll('Theke');

  expect(replacing.open.value.size).toBe(0);
  expect(contents()).toEqual(['Theke auf', 'Kasse zu']);
  expect(done).toHaveBeenCalledExactlyOnceWith({ replaced: 1, left: 1 });
});

it('SVE-01 AK3: with a text that would become too long should leave it as it is', async () => {
  const long = `${'x'.repeat(limits.textCharacters - 5)}Kasse`;
  write(long);
  write('Kasse');
  await find('kasse');

  await replacing.replaceAll('Kassenhaus');

  expect(contents()).toEqual([long, 'Kassenhaus']);
  expect(done).toHaveBeenCalledExactlyOnceWith({ replaced: 1, left: 1 });
});

it('SVE-03 AK1: with all hits about to be replaced should secure the board as it was', async () => {
  write('Kasse');
  await find('kasse');
  const secured: unknown[] = [];
  secure.mockImplementation(() => {
    secured.push(contents());
    return Promise.resolve();
  });

  await replacing.replaceAll('Theke');

  expect(secured).toEqual([['Kasse']]);
  expect(contents()).toEqual(['Theke']);
});

it('SVE-03 AK1: with the board not secured should replace nothing and say why', async () => {
  write('Kasse');
  await find('kasse');
  const refusal = new ApiError('round_running');
  secure.mockRejectedValue(refusal);

  const replaced = replacing.replaceAll('Theke');

  await expect(replaced).rejects.toBe(refusal);
  expect(contents()).toEqual(['Kasse']);
  expect(done).not.toHaveBeenCalled();
});

it('with another word looked for meanwhile should replace nothing', async () => {
  write('Kasse und Leim');
  await find('kasse');

  const waiting = replacing.replaceAll('Theke');
  search.change({ text: 'leim' });
  await waiting;

  expect(contents()).toEqual(['Kasse und Leim']);
  expect(done).not.toHaveBeenCalled();
});

it('with all hits asked to be replaced twice at once should do it once', async () => {
  write('Kasse');
  await find('kasse');

  await Promise.all([replacing.replaceAll('Theke'), replacing.replaceAll('Theke')]);

  expect(secure).toHaveBeenCalledOnce();
  expect(done).toHaveBeenCalledExactlyOnceWith({ replaced: 1, left: 0 });
});

it('with the search closed while the tools are loading should change nothing', async () => {
  write('Kasse');
  await find('kasse');

  const waiting = replacing.replaceAll('Theke');
  search.end();
  await waiting;

  expect(contents()).toEqual(['Kasse']);
  expect(done).not.toHaveBeenCalled();
});
