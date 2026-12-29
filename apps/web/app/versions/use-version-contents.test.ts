import type { BoardObject, DocumentView } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, shallowRef, type EffectScope } from 'vue';
import { boardObject, runIn, viewOf } from '../board/test-support';
import { useVersionContents } from './use-version-contents';

interface Contents {
  readonly objects: readonly BoardObject[];
}

const frame = boardObject('frame', { isVeiled: false }, { id: 'f', text: 'Later' });
const veiled = boardObject('frame', { isVeiled: true }, { id: 'f', text: 'Later' });
const note = boardObject('note', { parent: 'f' }, { id: 'n', text: 'Surprise' });
const other = boardObject('note', {}, { id: 'o', text: 'Paint' });
const whole: Contents = { objects: [frame, note, other] };

const view = shallowRef<DocumentView | null>(null);
const ask = vi.fn<() => Promise<Contents>>();
let scope: EffectScope;

const open = () => runIn(scope, () => useVersionContents(ask, () => view.value));

beforeEach(() => {
  view.value = viewOf(frame, note, other);
  ask.mockReset().mockResolvedValue(whole);
  scope = effectScope();
});

afterEach(() => {
  scope.stop();
});

it('WRK-13 AK2: with something hidden twice while a version is open should ask for it again each time', async () => {
  const again = Promise.withResolvers<Contents>();
  ask.mockResolvedValueOnce(whole).mockReturnValueOnce(again.promise);
  const { contents } = open();
  await vi.waitFor(() => {
    expect(contents.value).toBe(whole);
  });

  view.value = viewOf(veiled, other);
  await vi.waitFor(() => {
    expect(contents.value).toBeNull();
  });
  const rest: Contents = { objects: [veiled, other] };
  again.resolve(rest);
  await vi.waitFor(() => {
    expect(contents.value).toBe(rest);
  });

  view.value = viewOf(veiled);
  await vi.waitFor(() => {
    expect(ask).toHaveBeenCalledTimes(3);
  });
});

it('WRK-13 AK2: with a frame hidden whose contents only the version has should ask for it again', async () => {
  view.value = viewOf(frame, other);
  const { contents } = open();
  await vi.waitFor(() => {
    expect(contents.value).toBe(whole);
  });

  view.value = viewOf(veiled, other);

  await vi.waitFor(() => {
    expect(ask).toHaveBeenCalledTimes(2);
  });
});

it('WRK-13 AK2: with something hidden before the answer arrives should ask for it again', async () => {
  const before = Promise.withResolvers<Contents>();
  const rest: Contents = { objects: [veiled, other] };
  ask.mockReturnValueOnce(before.promise).mockResolvedValueOnce(rest);
  const { contents } = open();
  view.value = viewOf(veiled, other);

  before.resolve(whole);

  await vi.waitFor(() => {
    expect(contents.value).toBe(rest);
  });
});

it('SVE-03 AK2: with something in it deleted before it was opened should ask for it only once', async () => {
  view.value = viewOf(frame, other);
  const { contents } = open();
  await vi.waitFor(() => {
    expect(contents.value).toBe(whole);
  });

  view.value = viewOf(frame, other, boardObject('note', {}, { id: 'new' }));
  await Promise.resolve();

  expect(contents.value).toBe(whole);
  expect(ask).toHaveBeenCalledOnce();
});

it('SVE-03 AK2: with a version that cannot be loaded should say why until another attempt works', async () => {
  const failure = new Error('offline');
  ask.mockRejectedValueOnce(failure);
  const { contents, problem, load } = open();
  await vi.waitFor(() => {
    expect(problem.value).toBe(failure);
  });

  await load();

  expect([contents.value, problem.value]).toEqual([whole, null]);
});
